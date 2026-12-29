#!/usr/bin/env node
// Seed the dedicated Box teaching vault through the Fly.io Sprites connector.
// Run inside the Sprite:  LABWATCH_RUNTIME=sprite node scripts/seed-box.js
// Requires Box connector access for this Sprite. No Box credential is stored here.
import { BoxService } from '../src/box.js';

const box = new BoxService({ inSprite: true });
try {
  const summary = await box.seedVault({ refresh: true });
  console.log(JSON.stringify(summary, null, 2));
  const status = await box.listVault({ refresh: true });
  if (status.source !== 'box') {
    console.error('Vault listing did not come from Box:', status.error);
    process.exit(1);
  }
  console.log(`\nVerified ${status.files.length} file(s) in Box folder “${status.folderName}” (${status.source}).`);
} catch (err) {
  console.error('Box seed failed:', err.message);
  process.exit(1);
}
