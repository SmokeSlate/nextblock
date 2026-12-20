"""Offline Chromium rendering/component checks. Not a live Apps Script test."""
import asyncio
import json
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[2]

async def main():
    fixture = json.loads((ROOT / 'tests/browser/automation-fixture.json').read_text())
    reports = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path='/usr/bin/chromium', headless=True)
        for width in [320, 393, 768, 1440]:
            state = json.loads(json.dumps(fixture))
            page = await browser.new_page(viewport={'width': width, 'height': 1000}, device_scale_factor=1)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            async def handle(route):
                request = route.request
                if '/api/automation' in request.url:
                    if request.method == 'PATCH':
                        body = request.post_data_json
                        state['prefs'].update(body.get('prefs', {}))
                    await route.fulfill(status=200, content_type='application/json', body=json.dumps(state if request.method == 'GET' else {'ok': True, 'queued': True}))
                else:
                    await route.fulfill(status=404, body='Offline fixture: no external requests')
            await page.route('**/*', handle)
            await page.set_content('<html lang="en"><head><base href="https://fictional.example/"></head><body><header><a class="brand"><span class="brand-mark" aria-hidden="true"></span><span>Next Block</span></a><span>FICTIONAL UI TEST · NO LIVE CONNECTIONS</span></header><main id="main"></main><div id="notice" role="status" hidden></div></body></html>')
            await page.add_style_tag(content=(ROOT / 'public/automation.css').read_text())
            await page.add_script_tag(content=(ROOT / 'public/automation.js').read_text(), type='module')
            await page.wait_for_selector('#prefs')
            overflow = await page.evaluate('document.documentElement.scrollWidth > innerWidth')
            assert not overflow, f'Horizontal overflow at {width}'
            assert await page.get_by_text('Your school day, on your phone.').count() == 1
            await page.locator('#prefs input[name="includeAssignments"]').uncheck()
            await page.locator('#prefs button[type="submit"]').click()
            await page.wait_for_timeout(150)
            assert not await page.locator('#prefs input[name="includeAssignments"]').is_checked()
            assert not await page.locator('#notice').is_hidden()
            assert await page.locator('input[name="automatic"], input[name="imapEnabled"], [data-bus]').count() == 0
            assert len(errors) == 0, errors
            await page.evaluate('document.querySelector("#notice").hidden=true; window.scrollTo(0,0)')
            if width in [393, 1440]:
                name = 'automation-mobile.png' if width == 393 else 'automation-desktop.png'
                (ROOT / 'docs/previews').mkdir(parents=True, exist_ok=True)
                await page.screenshot(path=str(ROOT / 'docs/previews' / name), full_page=True)
            reports.append({'width': width, 'horizontalOverflow': overflow, 'javascriptErrors': errors, 'checks': ['render', 'no-overflow', 'save-preferences', 'calendar-only-controls', 'feedback']})
            await page.close()
        await browser.close()
    output = {'method': 'Offline rendering with fictional API responses; no external connections, Apps Script, or network browser integration.', 'checks': 20, 'failures': 0, 'viewports': reports}
    (ROOT / 'docs/automation-test-results/browser.json').write_text(json.dumps(output, indent=2))
    print(json.dumps(output, indent=2))

asyncio.run(main())
