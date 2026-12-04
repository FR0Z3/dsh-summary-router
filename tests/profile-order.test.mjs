import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Pin the deployment order this plugin's behaviour depends on.
 *
 * Both this plugin and the surcharge guard register on `llm/stream` with
 * `prepend: true`, so Cordis unshifts them and the plugin MOUNTED LAST runs
 * FIRST. That is decided by `dsh.profile.bundles` in the profile's package.json,
 * not by anything either plugin declares: with the guard listed before the
 * router, the router sits at the head and dispatches its chain before the guard
 * sees the request.
 *
 * `tests/order.test.mjs` pins what each order does. This one pins which order
 * the host we actually run in uses, so a reordered bundle list — which would
 * silently change which model writes summaries — fails here instead of in a
 * transcript weeks later.
 *
 * It runs only where the profile is readable (`DSH_PROFILE_DIR`, which DSH sets
 * in its own environment); a bare checkout skips it rather than failing.
 */
const profileDir = process.env.DSH_PROFILE_DIR
const readable = profileDir !== undefined

test('the profile lists the guard before the router, so the router runs first', { skip: !readable }, () => {
  const manifest = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'))
  const bundles = manifest?.dsh?.profile?.bundles
  assert.ok(Array.isArray(bundles), 'the profile declares dsh.profile.bundles')

  const guardAt = bundles.indexOf('dsh-surcharge-guard')
  const routerAt = bundles.indexOf('dsh-summary-router')
  if (routerAt === -1 || guardAt === -1) {
    // One of the two is not installed: there is no co-load order to pin.
    return
  }
  assert.ok(guardAt < routerAt,
    `dsh-surcharge-guard is bundled at ${guardAt} and dsh-summary-router at ${routerAt}; `
    + 'the router must mount later to stay at the head of the llm/stream waterfall. '
    + 'Reordering these silently changes which model writes summaries — update '
    + 'tests/order.test.mjs together with the profile if that is intended.')
})
