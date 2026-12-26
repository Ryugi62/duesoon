"""Made-up contests for tests. Reviews we write ourselves only ever go on these, never on a real contest."""
import json

SAMPLE_ID = 'sample-hack-day'  # comes with ?demo=1 (public/adapters.js), closed, two made-up reviews


async def add_contests(ctx, *contests):
    """Append contests to the bundled data for this browser context only."""
    if not contests:
        return

    async def handle(route):
        r = await route.fetch()
        body = await r.text() + ';window.DUESOON_DATA.contests.push(...' + json.dumps(contests) + ');'
        await route.fulfill(response=r, body=body)
    await ctx.route('**/data.js', handle)
