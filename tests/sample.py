"""Made-up contests for tests and previews. Reviews we write ourselves only ever go on these, never on a real contest."""
import json

SAMPLE = {'id': 'sample-hack-day', 'name': 'Sample Hack Day', 'kind': 'hackathon', 'due': '2026-11-28', 'timeKnown': False,
          'prizeUsd': 0, 'src': 'example.org', 'url': 'https://example.org/sample-hack-day', 'pi': False}


async def add_contests(ctx, *contests):
    """Append contests to the bundled data for this browser context only."""
    async def handle(route):
        r = await route.fetch()
        body = await r.text() + ';window.DUESOON_DATA.contests.push(...' + json.dumps(contests) + ');'
        await route.fulfill(response=r, body=body)
    await ctx.route('**/data.js', handle)
