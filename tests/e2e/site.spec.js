import { auditPageMetadata } from '../../shared/dust-wave-platform/packages/test-core/src/page-metadata.js';
import { mockTurnstile } from './turnstile-mock.js';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { test,expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForStableRendering,applyTextScale } from '../../shared/dust-wave-platform/packages/test-core/src/rendering.js';
const entryFormVersion='group-location-2026-11-04';
const publicPages=['./','chile/','partners/','drawing-rules/','hot-spot-rules/','privacy/'];
const location={city:'Albuquerque',stateProvince:'NM',country:'USA'};
async function fillLocation(page){for(const [name,value] of Object.entries(location))await page.locator(`[name=${name}]`).fill(value);}
async function expectWholeWords(locator) {
  const label = await locator.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element.firstChild);
    return {lines:range.getClientRects().length, words:range.toString().trim().split(/\s+/).length};
  });
  expect(label.lines, locator + ' should wrap on whole words').toBeLessThanOrEqual(label.words);
}
const api='https://nob-hill-chile-drop-api.jogo.workers.dev';
const headers={'access-control-allow-origin':'http://127.0.0.1:4173','access-control-allow-headers':'Content-Type, Authorization','access-control-allow-methods':'GET, POST, PATCH, DELETE, OPTIONS'};
// Keep the third-party map out of CI; actual tiles/controls are checked visually at release.
test.beforeEach(async({page})=>{
  await mockTurnstile(page);
  await page.route('https://www.openstreetmap.org/export/embed.html?*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="en"><title>Venue map</title><body><p>Hotel Zazz map preview</p><a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a></body></html>'}));
});
async function mock(page,handler){await page.route(api+'/**',async route=>{if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});const path=new URL(route.request().url()).pathname;const body=handler?await handler(path,route.request()):{registrationOpen:true,capacity:2000};return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(path==='/api/config'?{turnstileSiteKey:'test-site-key',mediaConsentVersion:'hot-spot-media-2026-11-04',entryFormVersion,maxGroupSize:8,...body}:body)});});}
test('responsive pages, landmarks and asset paths work at the configured site root',async({page,request})=>{
  await mock(page);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  for(const width of [320,375,768,1024,1440]){await page.setViewportSize({width,height:900});await page.goto('./');await waitForStableRendering(page);await expect(page.locator('h1')).toHaveCount(1);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await expect(page.getByRole('button',{name:'Enter the free drawing'})).toBeVisible();}
  const paths=await page.locator('a[href],img[src],script[src],link[rel=stylesheet]').evaluateAll(nodes=>nodes.map(n=>n.href||n.src).filter(url=>url?.startsWith(location.origin)).map(url=>new URL(url).pathname));
  for(const path of new Set(paths)){const response=await request.get(path);expect(response.status(),path).toBe(200);}
  expect(errors).toEqual([]);
});
test('custom-domain pages and calendar use the canonical root without the old project prefix',async({page,request})=>{
  await mock(page);
  for(const path of ['', 'entry/', 'admin/', 'pass/', 'check-in/']){
    await page.goto(`./${path}`);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href',`https://chiledrop.com/${path}`);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content',`https://chiledrop.com/${path}`);
    const resources=await page.locator('script[src],link[rel=stylesheet],link[rel=icon]').evaluateAll(nodes=>nodes.map(n=>n.src||n.href).filter(url=>url.startsWith(location.origin)));
    for(const url of resources){
      expect(new URL(url).pathname).not.toContain('/nob-hill-chile-drop/');
      expect((await request.get(url)).status(),url).toBe(200);
    }
  }
  const calendar=await request.get('event.ics');
  expect(calendar.status()).toBe(200);
  const ics = await calendar.text();
  for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  expect(ics.replace(/\r\n /g,'')).toContain('\r\nURL:https://chiledrop.com/\r\n');
});
test('countdown sits below the header and the hero fits the first desktop and phone viewport',async({page})=>{
  await mock(page);
  for(const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,768],[768,1024],[390,844],[375,667],[320,568]]){
    await page.setViewportSize({width,height});await page.goto('./');await waitForStableRendering(page);
    const header=await page.locator('.site-header').boundingBox();
    const countdown=await page.locator('.countdown-strip').boundingBox();
    const hero=await page.locator('.hero').boundingBox();
    expect(Math.abs(countdown.y-header.y-header.height)).toBeLessThan(1);
    expect(Math.abs(hero.y-countdown.y-countdown.height)).toBeLessThan(1);
    expect(hero.y+hero.height,`${width} × ${height}: entire hero above the fold`).toBeLessThanOrEqual(height+1);
    await expect(page.locator('.hero__actions .button')).toBeInViewport({ratio:1});
    await expect(page.locator('.hero__details')).toContainText('Hot Spot opens at 10pm MT');
  }
});
test('drawing invitation reaches the form and the venue map has a usable external fallback',async({page})=>{
  await mock(page);await page.goto('./');
  const invite=page.locator('.hero__actions a');
  await expect(invite).toHaveCount(1);
  await invite.focus();await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#hot-spot$/);
  await expect(page.locator('[data-entry-form]')).toBeVisible();
  const map=page.locator('.venue-map iframe');
  await map.scrollIntoViewIfNeeded();
  await expect(map).toHaveAttribute('title',/Hotel Zazz/);
  await expect(map).toHaveAttribute('loading','lazy');
  const url=new URL(await map.getAttribute('src'));
  expect(url.origin).toBe('https://www.openstreetmap.org');
  expect(url.searchParams.get('marker')).toMatch(/^[-\d.]+,[-\d.]+$/);
  const fallback=page.getByRole('link',{name:'View larger map'});
  await fallback.focus();await expect(fallback).toBeFocused();
  await expect(fallback).toHaveAttribute('href',/^https:\/\/www\.openstreetmap\.org\//);
  await page.setViewportSize({width:320,height:568});await applyTextScale(page,200);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('entry validates and sends one free group, then shows a confirmation instruction',async({page})=>{
  let submitted;await mock(page,(path,request)=>{if(path==='/api/entries'){submitted=request.postDataJSON();return{ok:true};}return{registrationOpen:true};});
  await page.goto('./#hot-spot');await page.getByLabel('Your name',{exact:true}).fill('Sample Guest');await page.getByLabel('Email address',{exact:true}).fill('guest@example.com');await page.getByLabel('People in your group',{exact:true}).selectOption('4');await fillLocation(page);await page.locator('[name=consent]').check();await page.locator('[name=mediaConsent]').check();await page.getByRole('button',{name:'Enter the free drawing'}).click();
  await expect(page.locator('[data-entry-status]')).toContainText('Check your inbox');expect(submitted).toEqual({turnstileToken:expect.stringMatching(/^test:entry:/),name:'Sample Guest',email:'guest@example.com',groupSize:4,...location,entryFormVersion,consent:true,mediaConsent:true,mediaConsentVersion:'hot-spot-media-2026-11-04'});expect(await page.evaluate(()=>Object.keys(localStorage))).toEqual([]);await expect(page.locator('[data-entry-form]')).not.toHaveAttribute('aria-busy','true');
});
test('entry and group edits require an explicit recording checkbox and expose the rules',async({page})=>{
  const submissions=[];
  await mock(page,(path,request)=>{
    if(path==='/api/entries') {submissions.push(request.postDataJSON());return {ok:true,entry:{name:'Guest',groupSize:2,status:'entered',canEdit:true,requiredMediaConsentVersion:'hot-spot-media-2026-11-04',requiredEntryFormVersion:entryFormVersion,maxGroupSize:8,...location}};}
    if(path.endsWith('/verify')) return {accessToken:'test-session',entry:{name:'Guest',groupSize:2,status:'entered',canEdit:true,requiredMediaConsentVersion:'hot-spot-media-2026-11-04',requiredEntryFormVersion:entryFormVersion,maxGroupSize:8,...location}};
    return {registrationOpen:true};
  });
  await page.goto('./#hot-spot');
  await page.getByLabel('Your name',{exact:true}).fill('Guest');
  await page.getByLabel('Email address',{exact:true}).fill('guest@example.test');
  await fillLocation(page);await page.locator('[name=consent]').check();
  const consent=page.locator('[name=mediaConsent]');
  await expect(consent).not.toBeChecked();
  await page.getByRole('button',{name:'Enter the free drawing'}).click();
  await expect(consent).toBeFocused();
  expect(submissions).toHaveLength(0);
  await page.keyboard.press('Space');
  await page.getByRole('button',{name:'Enter the free drawing'}).click();
  await expect(page.locator('[data-entry-status]')).toContainText('Check your inbox');
  expect(submissions[0].mediaConsent).toBe(true);
  await page.getByRole('link',{name:'Hot Spot rules',exact:true}).first().click();
  await expect(page.locator('h1')).toHaveText('Hot Spot rules.');
  await expect(page.locator('#recording')).toBeVisible();
  await page.goto('entry/#token=test-only');
  await fillLocation(page);await page.locator('[name=consent]').check();
  await expect(consent).not.toBeChecked();
  await page.getByRole('button',{name:'Save group details'}).click();
  expect(submissions).toHaveLength(1);
  await consent.check();
  await page.getByRole('button',{name:'Save group details'}).click();
  await expect(page.locator('[data-page-status]')).toContainText('saved');
  expect(submissions[1]).toMatchObject({mediaConsent:true,mediaConsentVersion:'hot-spot-media-2026-11-04'});
});

const streamUrl='https://reflect-city-of-albuquerque.cablecast.tv/cablecastapi/live?channel_id=2&use_cdn=true';
async function mockStream(page){await page.route('https://reflect-city-of-albuquerque.cablecast.tv/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="en"><title>Test player</title><body style="background:#000;color:#fff"><p>Channel 26 test player</p><button>Play</button></body></html>'}));}
test('display refresh swaps the fixed embed without reloading it and restores motion safely',async({page})=>{
  let mode='animation';
  await page.clock.install();
  await mock(page,()=>({registrationOpen:true,heroMedia:mode}));
  await mockStream(page);
  await page.goto('./');
  await expect(page.locator('[data-entry-form]')).toBeVisible();
  await expect(page.locator('[data-stream-player] iframe')).toHaveCount(0);
  await page.getByRole('button',{name:'Pause animation',exact:true}).focus();
  mode='channel26';await page.clock.fastForward(60_000);
  const frame=page.locator('[data-stream-player] iframe');
  await expect(frame).toHaveAttribute('src',streamUrl);
  await expect(page.locator('.hero__art')).toBeHidden();
  await expect(page.locator('#hero-title')).toBeFocused();
  const backgroundControl=page.locator('.hero__stream [data-motion-toggle]');
  await expect(backgroundControl).toBeVisible();await backgroundControl.click();
  await expect(backgroundControl).toHaveAccessibleName('Resume background animation');
  await expect.poll(()=>page.locator('.hero .falling-chiles__drop').first().evaluate(el=>el.getAnimations()[0]?.playState)).toBe('paused');
  await frame.evaluate(el=>el.dataset.retained='yes');
  await page.clock.fastForward(60_000);
  await expect(frame).toHaveAttribute('data-retained','yes');
  // A config outage retains the last known display and does not reload the stream.
  await page.unroute(api+'/**');await page.route(api+'/**',route=>route.abort());
  await page.clock.fastForward(60_000);
  await expect(frame).toHaveAttribute('data-retained','yes');
  await page.unroute(api+'/**');await mock(page,()=>({registrationOpen:true,heroMedia:'animation'}));
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('[data-hero-stream] a').focus();
  await page.clock.fastForward(60_000);
  await expect(frame).toHaveCount(0);
  await expect(page.locator('.hero__art')).toBeVisible();
  await expect(page.locator('#hero-title')).toBeFocused();
  await expect(page.locator('[data-motion-toggle]:visible')).toHaveCount(0);
});
test('stream and rules reflow on small phones and with enlarged text',async({page})=>{
  await mock(page,()=>({registrationOpen:true,heroMedia:'channel26'}));await mockStream(page);
  for(const [width,height] of [[1440,900],[375,667],[320,568]]) {
    await page.setViewportSize({width,height});await page.goto('./');await waitForStableRendering(page);
    await expect(page.locator('[data-stream-player] iframe')).toBeVisible();
    const player=await page.locator('[data-stream-player]').boundingBox();
    expect(player.width).toBeGreaterThanOrEqual(width<760?width-50:300);
    expect(player.y+player.height).toBeLessThanOrEqual(height);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await applyTextScale(page,200);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.goto('hot-spot-rules/');await waitForStableRendering(page);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await applyTextScale(page,200);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(results.violations).toEqual([]);
});
test('admin can save or restore homepage display after drawing lock, with honest error feedback',async({page})=>{
  const snapshot={entries:[],total:0,counts:{totalOrders:0,verifiedOrders:0,verifiedPeople:0},settings:{registrationOpen:false,capacity:2000,locked:true,heroMedia:'animation'},preview:null,drawing:null,outbox:{}};
  const writes=[];
  await mock(page,(path,request)=>{
    if(path.endsWith('/verify'))return {accessToken:'admin-session'};
    if(path==='/api/admin/display'){writes.push(request.postDataJSON());expect(request.headers().authorization).toBe('Bearer admin-session');snapshot.settings.heroMedia=request.postDataJSON().heroMedia;return {settings:snapshot.settings};}
    return snapshot;
  });
  await page.goto('admin/#token=test-only');
  await expect(page.getByRole('button',{name:'Save registration settings'})).toBeDisabled();
  await page.getByLabel('Show on the homepage').selectOption('channel26');
  await page.getByRole('button',{name:'Save homepage display'}).click();
  await expect(page.locator('[data-display-status]')).toContainText('now shows Channel 26');
  await page.reload();await expect(page.getByLabel('Show on the homepage')).toHaveValue('channel26');
  await page.getByLabel('Show on the homepage').selectOption('animation');
  await page.getByRole('button',{name:'Save homepage display'}).click();
  await expect(page.locator('[data-display-status]')).toContainText('now shows the chile animation');
  expect(writes).toEqual([{heroMedia:'channel26'},{heroMedia:'animation'}]);
  await page.unroute(api+'/**');await page.route(api+'/**',route=>route.abort());
  await page.getByLabel('Show on the homepage').selectOption('channel26');
  await page.getByRole('button',{name:'Save homepage display'}).click();
  await expect(page.locator('[data-display-status]')).toHaveAttribute('data-kind','error');
  await expect(page.getByRole('button',{name:'Save homepage display'})).toBeEnabled();
});
test('publication shows a private result notice even if an older API sends counts', async ({ page }) => {
  const config = { registrationOpen: false, resultsPublished: true, results: null };
  await mock(page, () => config);
  for (const results of [null, { selectedOrders: 123, selectedPeople: 456 }]) {
    config.results = results;
    await page.goto('./');
    const notice = page.locator('[data-registration-status]');
    await expect(notice).toContainText(/check your email/i);
    await expect(notice).not.toContainText(/\d/);
    await expect(page.locator('[data-entry-form]')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Hot Spot check-in' })).toHaveAttribute('href', '#arrival');
    await expect(page.locator('[data-group-link]')).toHaveAttribute('href', '/entry/');
    expect(await page.locator('main').innerText()).not.toMatch(/enter the (free )?drawing|we.ll announce the drawing/i);
    expect(await page.evaluate(() => Boolean(window.turnstile))).toBe(false);
  }
});
test('button changes remove the registration form, keep focus and restore the same fields only while open', async ({page}) => {
  const config = { registrationOpen: true, heroCta: 'auto' };
  await page.clock.install();
  await mock(page, () => config);
  await page.goto('./');
  const button = page.locator('[data-home-button]');
  const name = page.locator('#entry-name');
  await expect(page.locator('[data-turnstile-status]')).toContainText('complete');
  await name.fill('Sample Guest');
  config.heroCta = 'watch';
  await page.clock.fastForward(60_000);
  await expect(button).toHaveAttribute('href', '#watch');
  await expect(page.locator('#arrival')).toBeFocused();
  await expect(page.locator('[data-entry-form]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__turnstileTest.widgets.size)).toBe(0);
  config.heroCta = 'auto';
  await page.clock.fastForward(60_000);
  await expect(name).toHaveValue('Sample Guest');
  await expect(page.locator('[data-turnstile-status]')).toContainText('complete');
  config.locked = true;
  config.resultsPublished = true;
  await page.clock.fastForward(60_000);
  await expect(button).toHaveAttribute('href', '#arrival');
  await expect(name).toHaveCount(0);
  await expect(page.locator('[data-registration-status]')).toContainText(/check your email/i);
});
test('guest check-in link and group recovery work on small phones and desktop', async ({page}) => {
  await mock(page, () => ({ registrationOpen: false, locked: true, resultsPublished: true, heroCta: 'auto' }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [width,height] of [[1440,900],[375,667],[320,568]]) {
    await page.setViewportSize({width,height});
    await page.goto('./');
    await expect(page.locator('[data-registration-status]')).toContainText(/check your email/i);
    await waitForStableRendering(page);
    const hero = await page.locator('.hero').boundingBox();
    expect(hero.y + hero.height).toBeLessThanOrEqual(height + 1);
    const button = page.getByRole('link', {name:'Hot Spot check-in'});
    await button.focus(); await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#arrival$/);
    await expect(page.locator('#pass-title')).toBeInViewport();
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-group-link]')).toBeFocused();
    await applyTextScale(page,200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expectWholeWords(page.locator('#pass-title'));
    await expectWholeWords(page.locator('[data-group-link]'));
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/entry\/$/);
    await expect(page.locator('[data-entry-link]')).toBeVisible();
  }
});
test('closed entry and network failure never show a false confirmation',async({page})=>{
  await mock(page,()=>({registrationOpen:false}));await page.goto('./');await expect(page.locator('[data-registration-status]')).toContainText('closed');await expect(page.locator('[data-entry-form]')).toBeHidden();
  await page.unroute(api+'/**');await page.route(api+'/**',route=>route.abort());await page.reload();await expect(page.locator('[data-registration-status]')).toContainText('could not reach');await expect(page.locator('[data-entry-form]')).toBeHidden();
});
test('new forms wait for a Worker that supports the required fields and consent',async({page})=>{
  await mock(page,path=>path.endsWith('/verify')?{accessToken:'test-session',entry:{name:'Guest',groupSize:1,status:'entered',canEdit:true}}:{registrationOpen:true,entryFormVersion:null});
  await page.goto('./');
  await expect(page.locator('[data-entry-form]')).toBeHidden();
  await expect(page.locator('[data-registration-status]')).toContainText('entry form is updated');
  await expect(page.locator('.hero__art')).toBeVisible();
  await page.goto('entry/#token=test-only');
  await expect(page.locator('[data-edit-entry]')).toBeHidden();
  await expect(page.locator('[data-entry-result]')).toContainText('Group editing is temporarily unavailable');
});
test('mobile navigation, keyboard FAQ and reduced motion remain usable',async({page})=>{
  await mock(page);await page.setViewportSize({width:375,height:812});await page.emulateMedia({reducedMotion:'reduce'});await page.goto('./');await page.getByRole('button',{name:'Open menu'}).click();await expect(page.locator('#mobile-nav')).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'Open menu'})).toBeFocused();await expect(page.locator('#mobile-nav')).toBeHidden();
  const question=page.locator('summary').filter({hasText:'How does the free drawing work?'});await question.focus();await page.keyboard.press('Enter');await expect(question.locator('..')).toHaveAttribute('open','');
});
test('chile loops automatically, can be paused, and respects reduced motion',async({page})=>{
  await mock(page);await page.goto('./');
  const chile=page.locator('.hero__sign .chile-drop');
  await expect.poll(()=>chile.evaluate(el=>el.getAnimations()[0]?.playState)).toBe('running');
  // Observe an actual repeat, rather than only checking the CSS iteration count.
  await chile.evaluate(el=>new Promise(resolve=>el.addEventListener('animationiteration',()=>resolve(true),{once:true})));
  await page.getByRole('button',{name:'Pause animation',exact:true}).click();
  await expect.poll(()=>chile.evaluate(el=>el.getAnimations()[0]?.playState)).toBe('paused');
  // CSS playState changes before the compositor finishes the pending pause.
  const pausedAt=await chile.evaluate(async el=>{const animation=el.getAnimations()[0];await animation.ready;return animation.currentTime;});
  await page.locator('footer').scrollIntoViewIfNeeded();await chile.scrollIntoViewIfNeeded();
  expect(await chile.evaluate(el=>el.getAnimations()[0].currentTime)).toBe(pausedAt);
  await page.getByRole('button',{name:'Resume animation',exact:true}).click();
  await expect.poll(()=>chile.evaluate(el=>el.getAnimations()[0]?.playState)).toBe('running');
  await page.locator('footer').scrollIntoViewIfNeeded();
  await expect.poll(()=>chile.evaluate(el=>el.getAnimations()[0]?.playState)).toBe('paused');
  await chile.scrollIntoViewIfNeeded();
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect.poll(()=>chile.evaluate(el=>el.getAnimations().length)).toBe(0);
  await expect(page.getByRole('button',{name:'Pause animation',exact:true})).toBeHidden();
});
test('WCAG 2.2 AA checks and 200% text reflow pass',async({page})=>{
  await mock(page);await page.goto('./');await waitForStableRendering(page);const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();expect(results.violations).toEqual([]);await applyTextScale(page,200);for(const width of [375,320]){await page.setViewportSize({width,height:667});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(await page.locator('[data-entry-form] .field').evaluateAll(fields=>fields.every(field=>field.scrollWidth<=field.clientWidth+1))).toBe(true);}
});
test('countdown stops at zero after Mountain Time midnight',async({page})=>{
  await mock(page);await page.clock.install({time:new Date('2027-01-01T07:00:01Z')});await page.goto('./');await expect(page.locator('#countdown-title')).toHaveText('Happy New Year, Albuquerque!');await expect(page.locator('[data-time=days]')).toHaveText('00');await expect(page.locator('[data-time=seconds]')).toHaveText('00');
});
test('event, calendar and FAQ remain useful without JavaScript',async({browser,baseURL})=>{
  const context=await browser.newContext({javaScriptEnabled:false,viewport:{width:375,height:812}});const page=await context.newPage();await page.goto(baseURL);await expect(page.locator('h1')).toBeVisible();await expect(page.locator('#mobile-nav')).toBeVisible();
  await expect(page.locator('[data-home-button]')).toHaveAttribute('href','#arrival');
  await expect(page.locator('[data-arrival-details]')).toBeVisible();
  await expect(page.locator('[data-entry-form]')).toHaveCount(0);
  await page.locator('summary').filter({hasText:'When does the chile drop?'}).click();await expect(page.locator('details[open]')).toContainText('January 1, 2027');await context.close();
});
test('verification clears link token and loads only the scoped group',async({page})=>{
  const entry={name:'Sample Guest',email:'guest@example.com',groupSize:3,status:'entered',canEdit:true,requiredMediaConsentVersion:'hot-spot-media-2026-11-04',requiredEntryFormVersion:entryFormVersion,maxGroupSize:8,...location};
  await mock(page,path=>path.endsWith('/verify')?{accessToken:'entry-session',entry}:{entry});
  await page.goto('entry/#token=sample-verification');
  const result=page.locator('[data-entry-result]');
  await expect(result).toBeVisible();
  await expect(page.locator('[data-page-status]')).toBeHidden();
  await expect(result).toContainText('entry in the free drawing is confirmed');
  await expect(result).toContainText('does not guarantee Hot Spot admission');
  await expect(result).toContainText('email you the result after the drawing');
  await expect(result).toContainText('selected or waitlisted');
  await expect(result).toContainText('Group size: 3.');
  await expect(result).toHaveAttribute('role','status');
  expect(new URL(page.url()).hash).toBe('');
  await expect(page.getByLabel('People in your group')).toHaveValue('3');
  await page.reload();
  await expect(result).toContainText('entry in the free drawing is confirmed');
  await expect(page.locator('[data-page-status]')).toBeHidden();
  await page.emulateMedia({reducedMotion:'reduce'});
  for(const viewport of [{width:1440,height:900},{width:375,height:667},{width:320,height:568}]){
    await page.setViewportSize(viewport);
    expect(await result.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await result.screenshot({path:test.info().outputPath(`entry-confirmed-${viewport.width}.png`)});
  }
  await applyTextScale(page,200);
  expect(await result.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.getByRole('button',{name:'Sign out of this entry'}).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-entry-link]')).toBeVisible();
});
test('failed private-link verification shows recovery without confirming an entry',async({page})=>{
  await page.route(api+'/**',route=>route.request().method()==='OPTIONS'
    ?route.fulfill({status:204,headers})
    :route.fulfill({status:410,headers,contentType:'application/json',body:JSON.stringify({error:'This link has expired.'})}));
  await page.goto('entry/#token=expired-test-only');
  await expect(page.locator('[data-page-status]')).toContainText('Request a fresh link');
  await expect(page.locator('[data-page-status]')).toHaveAttribute('data-kind','error');
  await expect(page.locator('[data-entry-result]')).toBeHidden();
  await expect(page.locator('[data-entry-link]')).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
});
test('admin protects drawing transitions and safely renders untrusted guest names',async({page})=>{
  const snapshot={entries:[{id:'one',name:'<img src=x onerror=alert(1)>',email:'test@example.com',groupSize:2,status:'entered'}],total:1,counts:{totalOrders:1,verifiedOrders:1,verifiedPeople:2},settings:{registrationOpen:true,capacity:2000,locked:false},preview:null,drawing:null,outbox:{sent:1}};
  await mock(page,(path)=>path.endsWith('/verify')?{accessToken:'admin-session'}:snapshot);await page.goto('admin/#token=admin-link');await expect(page.locator('[data-admin-dashboard]')).toBeVisible();await expect(page.getByRole('button',{name:'Prepare drawing'})).toBeDisabled();await expect(page.getByRole('button',{name:'Commit reviewed result'})).toBeDisabled();await expect(page.locator('[data-entries] img')).toHaveCount(0);await expect(page.locator('[data-entries]')).toContainText('<img src=x');expect(new URL(page.url()).hash).toBe('');await expect(page.locator('meta[name=robots]')).toHaveAttribute('content','noindex,follow');
  const email=page.locator('[data-email-summary]');
  await expect(email).toHaveText('Email status: 1 accepted for sending.');
  snapshot.outbox={sent:11,queued:2,sending:1,failed:1,needs_review:3,expired:4,suppressed:2};
  const refresh=page.getByRole('button',{name:'Refresh',exact:true});
  await refresh.focus();await page.keyboard.press('Enter');
  await expect(email).toHaveText('Email status: 2 waiting to send; 1 sending; 11 accepted for sending; 1 failed; 3 awaiting review; 4 expired before sending; 2 stopped.');
  await expect(refresh).toBeEnabled();
  await expect(page.getByRole('button',{name:'Prepare drawing'})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Commit reviewed result'})).toBeDisabled();
  await page.emulateMedia({reducedMotion:'reduce'});
  for(const [width,height] of [[1280,800],[375,667],[320,568]]){
    await page.setViewportSize({width,height});
    await email.scrollIntoViewIfNeeded();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.locator('[data-email-status]').screenshot({path:test.info().outputPath(`email-status-${width}.png`)});
  }
  await applyTextScale(page,200);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  // A taller capture avoids clipping this long paragraph; reflow was checked at 320×568 above.
  await page.setViewportSize({width:320,height:1200});
  await page.locator('[data-email-status]').screenshot({path:test.info().outputPath('email-status-320-enlarged.png')});
  await page.setViewportSize({width:320,height:568});
  snapshot.outbox={sent:0};await refresh.click();
  await expect(email).toHaveText('No emails queued or sent yet.');
  snapshot.outbox={};await refresh.click();
  await expect(email).toHaveText('No emails queued or sent yet.');
});


test('location fields default country, block incomplete locations and offer only groups of one through eight, and round-trip owner edits',async({page})=>{
  const submissions=[];
  let entry={name:'Guest',groupSize:8,status:'entered',canEdit:true,requiredMediaConsentVersion:'hot-spot-media-2026-11-04',requiredEntryFormVersion:entryFormVersion,maxGroupSize:8,...location};
  await mock(page,(path,request)=>{
    if(path.endsWith('/verify'))return {accessToken:'entry-session',entry};
    if(path==='/api/entries'){const body=request.postDataJSON();submissions.push(body);entry={...entry,...body};return {ok:true,entry};}
    return {registrationOpen:true};
  });
  await page.goto('./#hot-spot');
  await page.getByLabel('Your name',{exact:true}).fill('Guest');
  await page.getByLabel('Email address',{exact:true}).fill('guest@example.test');
  await expect(page.getByLabel('Country',{exact:true})).toHaveValue('USA');
  await page.locator('[name=consent]').check();await page.locator('[name=mediaConsent]').check();
  const submit=page.getByRole('button',{name:'Enter the free drawing'});
  for(const field of ['city','stateProvince','country']){
    await fillLocation(page);await page.locator(`[name=${field}]`).fill('');await submit.click();
    await expect(page.locator(`[name=${field}]`)).toBeFocused();expect(submissions).toHaveLength(0);
  }
  await fillLocation(page);
  await expect(page.locator('[name=groupSize] option')).toHaveText(['1','2','3','4','5','6','7','8']);
  await page.locator('[name=groupSize]').selectOption('8');await submit.click();
  await expect(page.locator('[data-entry-status]')).toContainText('Check your inbox');
  expect(submissions[0]).toMatchObject({...location,groupSize:8,entryFormVersion});
  await expect(page.getByLabel('Country',{exact:true})).toHaveValue('USA');
  await page.goto('entry/#token=test-only');
  await expect(page.locator('[name=groupSize] option')).toHaveText(['1','2','3','4','5','6','7','8']);
  for(const [field,value] of Object.entries(location))await expect(page.locator(`[name=${field}]`)).toHaveValue(value);
  await page.locator('[name=city]').fill('Montréal');await page.locator('[name=stateProvince]').fill('Québec');await page.locator('[name=country]').fill('Canada');
  await page.locator('[name=consent]').check();await page.locator('[name=mediaConsent]').check();
  await page.getByRole('button',{name:'Save group details'}).click();
  await expect(page.locator('[data-page-status]')).toContainText('saved');
  expect(submissions[1]).toMatchObject({city:'Montréal',stateProvince:'Québec',country:'Canada',entryFormVersion});
  await expect(page.locator('[name=city]')).toHaveValue('Montréal');
});


test('photographic chiles fall vertically and share pause state across the page',async({page})=>{
  await mock(page);await page.goto('./');
  const hero=page.locator('.hero [data-falling-chiles]');
  const drop=hero.locator('.falling-chiles__drop').first();
  const footer=page.locator('.site-footer [data-falling-chiles]');
  const footerDrop=footer.locator('.falling-chiles__drop').first();
  await expect.poll(()=>drop.evaluate(el=>el.getAnimations()[0]?.playState)).toBe('running');
  await expect.poll(()=>footerDrop.evaluate(el=>el.getAnimations()[0]?.playState)).toBe('paused');
  const start=await drop.boundingBox();
  await expect.poll(async()=>{const next=await drop.boundingBox();expect(Math.abs(next.x-start.x)).toBeLessThan(.1);return next.y-start.y;}).toBeGreaterThan(3);
  await page.getByRole('button',{name:'Pause animation',exact:true}).click();
  await expect.poll(()=>drop.evaluate(el=>el.getAnimations()[0]?.playState)).toBe('paused');
  // Wait for the compositor's pending pause before recording the frozen frame.
  const time=await drop.evaluate(async el=>{const animation=el.getAnimations()[0];await animation.ready;return animation.currentTime;});
  await footer.scrollIntoViewIfNeeded();
  await expect.poll(()=>footerDrop.evaluate(el=>el.getAnimations()[0]?.playState)).toBe('paused');
  await expect(page.getByRole('button',{name:'Resume animations',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Resume animations',exact:true}).focus();await page.keyboard.press('Enter');
  await expect.poll(()=>footerDrop.evaluate(el=>el.getAnimations()[0]?.playState)).toBe('running');
  expect(await drop.evaluate(el=>el.getAnimations()[0].currentTime)).toBe(time);
  await hero.scrollIntoViewIfNeeded();
  await expect.poll(()=>drop.evaluate(el=>el.getAnimations()[0]?.playState)).toBe('running');
  await expect.poll(()=>footerDrop.evaluate(el=>el.getAnimations()[0]?.playState)).toBe('paused');
  // Exercise the hidden-document lifecycle without opening external pages or sending requests.
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  await expect.poll(()=>drop.evaluate(el=>el.getAnimations()[0]?.playState)).toBe('paused');
  await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
  await expect.poll(()=>drop.evaluate(el=>el.getAnimations()[0]?.playState)).toBe('running');
});

test('backgrounds are still with reduced motion, absent in forced colors and confined to the homepage',async({page})=>{
  await mock(page);await page.emulateMedia({reducedMotion:'reduce'});await page.goto('./');
  await expect(page.locator('[data-falling-chiles]')).toHaveCount(4);
  await expect(page.locator('[data-motion-toggle]:visible')).toHaveCount(0);
  expect(await page.locator('.falling-chiles__drop').evaluateAll(nodes=>nodes.every(node=>node.getAnimations().length===0))).toBe(true);
  const layer=await page.locator('.hero [data-falling-chiles]').boundingBox();
  const drop=await page.locator('.hero .falling-chiles__drop').first().boundingBox();
  expect(drop.y).toBeGreaterThan(layer.y);expect(drop.y).toBeLessThan(layer.y+layer.height);
  await page.emulateMedia({forcedColors:'active'});
  await expect(page.locator('[data-falling-chiles]:visible')).toHaveCount(0);
  await page.goto('entry/');await expect(page.locator('[data-falling-chiles]')).toHaveCount(0);
});


test('compact drawing field pairs wrap on narrow cards and enlarged text with keyboard order intact',async({page})=>{
  await mock(page);
  const form=page.locator('[data-entry-form]');
  for(const [width,paired] of [[1440,true],[1024,true],[768,false],[640,true],[375,false],[320,false]]){
    await page.setViewportSize({width,height:900});await page.goto('./');await waitForStableRendering(page);await expect(form).toBeVisible();
    for(const [a,b] of [['email','groupSize'],['city','stateProvince']]){
      const first=await form.locator(`[name=${a}]`).boundingBox(),second=await form.locator(`[name=${b}]`).boundingBox();
      if(paired){expect(Math.abs(first.y-second.y)).toBeLessThan(1);expect(second.x).toBeGreaterThan(first.x+first.width);}
      else expect(second.y).toBeGreaterThan(first.y+first.height);
      expect(first.height).toBeGreaterThanOrEqual(48);expect(second.height).toBeGreaterThanOrEqual(48);
    }
    await applyTextScale(page,200);
    await expectWholeWords(form.locator('button[type=submit]'));
    for(const [a,b] of [['email','groupSize'],['city','stateProvince']]){
      const first=await form.locator(`[name=${a}]`).boundingBox(),second=await form.locator(`[name=${b}]`).boundingBox();expect(second.y).toBeGreaterThan(first.y+first.height);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await form.locator('[name=email]').focus();
  for(const name of ['groupSize','city','stateProvince','country']){await page.keyboard.press('Tab');await expect(form.locator(`[name=${name}]`)).toBeFocused();}
});

test('server-rendered share metadata uses the live PNG while the shared browser countdown ticks',async({page,request})=>{
  const html=await (await request.get('./')).text();
  expect(html).toContain('property="og:image" content="https://nob-hill-chile-drop-api.jogo.workers.dev/share/countdown.png"');
  await mock(page);await page.clock.install({time:new Date('2026-12-30T03:55:54Z')});await page.clock.pauseAt(new Date('2026-12-30T03:55:55Z'));await page.goto('./');
  const errors = await page.evaluate('(' + auditPageMetadata + ')(document, location.pathname, {image:{width:1200,height:630,type:"image/png"}})');
  expect(errors).toEqual([]);
  for(const [unit,value] of Object.entries({days:'02',hours:'03',minutes:'04',seconds:'05'}))await expect(page.locator(`[data-time=${unit}]`)).toHaveText(value);
  await page.clock.fastForward(1000);await expect(page.locator('[data-time=seconds]')).toHaveText('04');
});

test('the Chile page works from the mobile menu and its captioned clip waits for playback',async({page,request})=>{
  await mock(page);
  await page.setViewportSize({width:320,height:568});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('./');
  await page.getByRole('button',{name:'Open menu'}).click();
  await page.getByRole('link',{name:'The Chile',exact:true}).press('Enter');
  await expect(page).toHaveURL(/\/chile\/$/);
  const images=page.locator('article img');
  await expect(images).toHaveCount(7);
  for(const image of await images.all()){
    await image.scrollIntoViewIfNeeded();
    await image.evaluate(img=>img.decode());
  }
  const video=page.locator('video');
  await page.getByRole('link',{name:'Watch the video'}).press('Enter');
  await expect(video).toBeFocused();
  await expect(video).toBeInViewport({ratio:0.99});
  await expect(video).toHaveJSProperty('paused',true);
  await expect(video).toHaveJSProperty('controls',true);
  const probe=await request.get(await video.getAttribute('src'),{headers:{Range:'bytes=0-1'}});
  expect(probe.status()).toBe(206);
  expect((await probe.body()).length).toBe(2);
  await expect.poll(()=>video.evaluate(v=>v.textTracks[0]?.cues?.length)).toBeGreaterThan(0);
  // Some Linux Chromium builds omit H.264/AAC.
  if(await video.evaluate(v=>v.canPlayType('video/mp4; codecs="avc1.64001f, mp4a.40.2"'))){
    await video.evaluate(async v=>{v.muted=true;await v.play();v.currentTime=12.5;});
    await expect.poll(()=>video.evaluate(v=>v.textTracks[0].activeCues?.[0]?.startTime)).toBeGreaterThan(10);
    await video.evaluate(v=>v.pause());
  }
  await applyTextScale(page);
  for(const width of [320,375,768,1440]){
    await page.setViewportSize({width,height:width===320?568:667});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
      [...document.querySelectorAll('figcaption')].every(el=>el.scrollWidth<=el.clientWidth))).toBe(true);
  }
});

test('Partner links are keyboard accessible, open in new tabs and include local logos',async({page,baseURL})=>{
  await mock(page);
  await page.setViewportSize({width:320,height:568});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('./');
  await expect(page.locator('header a[href$="/partners/"]')).toHaveCount(0);
  const footerLink=page.getByRole('contentinfo').getByRole('link',{name:'Partners'});
  await footerLink.press('Enter');
  await expect(page).toHaveURL(/\/partners\/$/);
  await expect(footerLink).toHaveAttribute('aria-current','page');
  const {partners}=parse(readFileSync('_data/event.yml','utf8'));
  const links=page.getByRole('main').getByRole('link');
  await expect(links).toHaveCount(partners.length);
  const skip=page.getByRole('link',{name:'Skip to content'});
  await skip.press('Enter');
  for(const [i,partner] of partners.entries()){
    await page.keyboard.press('Tab');
    const link=links.nth(i);
    await expect(link).toBeFocused();
    await expect(link).toHaveAccessibleName(partner.name);
    await expect(link).toHaveAttribute('href',partner.url);
    await expect(link).toHaveAttribute('target','_blank');
    await expect(link).toHaveAttribute('rel',/\bnoopener\b/);
    const logo=link.locator('img');
    await expect(logo).toHaveJSProperty('src',new URL(`assets/partners/${partner.logo}.webp`,baseURL).href);
    await logo.evaluate(img=>img.decode());
  }
  await applyTextScale(page);
  await expect(skip).not.toBeInViewport();
  await skip.focus();
  await expect(skip).toBeInViewport({ratio:1});
  for(const width of [320,375,768,1440]){
    await page.setViewportSize({width,height:width===320?568:667});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});

test('search metadata is specific to each page and event markup describes public viewing without promising admission',async({page,request})=>{
  await mock(page);
  const titles=new Set(),descriptions=new Set();
  for(const path of publicPages){
    await page.goto(path);
    const title=await page.title(),description=await page.locator('meta[name="description"]').getAttribute('content');
    expect(title).toContain('Nob Hill Chile Drop');expect(description.length).toBeGreaterThan(40);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content',title);
    await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute('content',title);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content',description);
    await expect(page.locator('meta[name="twitter:description"]')).toHaveAttribute('content',description);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href',new URL(path,'https://chiledrop.com/').href);
    titles.add(title);descriptions.add(description);
    if(path!=='./')await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
  }
  expect(titles.size).toBe(publicPages.length);expect(descriptions.size).toBe(publicPages.length);
  // Parse the initial HTML, so search engines do not need JavaScript or a working API.
  const html=await (await request.get('./')).text();
  const event=JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  expect(event['@type']).toBe('Event');expect(event.startDate).toBe('2026-12-31');
  expect(event.isAccessibleForFree).toBe(true);expect(event.offers).toBeUndefined();expect(event.endDate).toBeUndefined();
  expect(event.url).toBe('https://chiledrop.com/');expect(event.location.name).toBe('Hotel Zazz');
  expect(event.location.address).toEqual({'@type':'PostalAddress',streetAddress:'3711 Central Ave NE',addressLocality:'Albuquerque',addressRegion:'NM',postalCode:'87108',addressCountry:'US'});
  expect((await request.get(new URL(event.image).pathname)).headers()['content-type']).toContain('image/png');
  await page.goto('./');
  await expect(page).toHaveTitle(/Albuquerque New Year's Eve 2026/);
  await expect(page.locator('.venue')).toContainText(`${event.location.address.streetAddress}, ${event.location.address.addressLocality}, ${event.location.address.addressRegion} ${event.location.address.postalCode}`);
  expect(await page.locator('body').innerText()).toContain(event.description);
});

test('public pages allow crawling and indexing while private pages stay noindex and outside the sitemap',async({page,request})=>{
  const robots=await (await request.get('robots.txt')).text();
  expect(robots).toMatch(/User-agent: \*\s+Allow: \//);
  expect(robots).not.toContain('Disallow:');expect(robots).toContain('Sitemap: https://chiledrop.com/sitemap.xml');
  const xml=await (await request.get('sitemap.xml')).text();
  const urls=[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>match[1]).sort();
  expect(urls).toEqual(publicPages.map(path=>new URL(path,'https://chiledrop.com/').href).sort());
  await mock(page);
  for(const path of publicPages){
    await page.goto(path);await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
  }
  for(const path of ['admin/','entry/','pass/','check-in/']){
    await page.goto(path);await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content','noindex,follow');
    await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
  }
});
