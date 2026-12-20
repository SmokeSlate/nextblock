"""Offline Chromium rendering/component checks. Not a live Apps Script test."""
import asyncio
import json
import os
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[2]

async def main():
    out = ROOT / "test-results"
    out.mkdir(exist_ok=True)
    fixture = json.loads((ROOT / 'tests/browser/automation-fixture.json').read_text())
    reports = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH', '/usr/bin/chromium'), headless=True)
        for width in [320, 393, 768, 1440]:
            state = json.loads(json.dumps(fixture))
            page = await browser.new_page(viewport={'width': width, 'height': 1000}, device_scale_factor=1)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            async def handle(route):
                request = route.request
                path = request.url.split('?')[0]
                if path == 'https://fictional.example/api/automation':
                    if request.method == 'PATCH':
                        body = request.post_data_json
                        state['prefs'].update(body.get('prefs', {}))
                    await route.fulfill(status=200, content_type='application/json', body=json.dumps(state if request.method == 'GET' else {'ok': True, 'queued': True}))
                elif path in ('https://fictional.example/automation.html', 'https://fictional.example/automation.css', 'https://fictional.example/automation.js'):
                    await route.fulfill(path=ROOT / 'public' / path.rsplit('/', 1)[1])
                else:
                    await route.fulfill(status=404, body='Offline fixture: no external requests')
            await page.route('**/*', handle)
            await page.goto('https://fictional.example/automation.html')
            await page.wait_for_selector('#prefs')
            overflow = await page.evaluate('document.documentElement.scrollWidth > innerWidth')
            assert not overflow, f'Horizontal overflow at {width}'
            assert await page.get_by_role('heading', name='Calendar sync', exact=True).count() == 1
            await page.locator('#prefs input[name="includeAssignments"]').uncheck()
            await page.locator('#prefs button[type="submit"]').click()
            await page.get_by_text('Calendar settings saved.', exact=True).wait_for()
            assert not await page.locator('#prefs input[name="includeAssignments"]').is_checked()
            assert not await page.locator('#notice').is_hidden()
            assert await page.locator('input[name="automatic"], input[name="imapEnabled"], [data-bus]').count() == 0
            assert len(errors) == 0, errors
            await page.evaluate('document.querySelector("#notice").hidden=true; window.scrollTo(0,0)')
            if width in [393, 1440]:
                name = 'automation-mobile.png' if width == 393 else 'automation-desktop.png'
                await page.screenshot(path=str(out / name), full_page=True)
            reports.append({'width': width, 'horizontalOverflow': overflow, 'javascriptErrors': errors, 'checks': ['render', 'no-overflow', 'save-preferences', 'calendar-only-controls', 'feedback']})
            await page.close()
        await browser.close()
    output = {'method': 'Offline rendering with fictional API responses; no external connections, Apps Script, or network browser integration.', 'checks': 20, 'failures': 0, 'viewports': reports}
    (out / 'automation-browser.json').write_text(json.dumps(output, indent=2))
    print(json.dumps(output, indent=2))

asyncio.run(main())
