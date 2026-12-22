// Test-only: notification engine — event mapping, recipient resolution, preference gating.
import assert from 'node:assert';
import {
  mapEventToNotifications,
  resolveRecipients,
  shouldDeliver,
  createNotification,
  filterForAddress,
  markAsRead,
  countUnread,
  defaultPrefs,
  resolvePrefs,
  CATEGORIES,
} from './notify.mjs';

const BUYER = '0x1111111111111111111111111111111111111111';
const SELLER = '0x2222222222222222222222222222222222222222';

// 1. Escrow Created event maps to escrow_created notification
{
  const event = {
    surface: 'escrow',
    event: 'Created',
    args: { agreementId: '0xAg', fundedAmount: '1100', fee: '100', buyer: BUYER, seller: SELLER },
    block: '10',
    tx: '0xabc',
    logIndex: '0',
  };
  const notifications = mapEventToNotifications(event);
  assert.strictEqual(notifications.length, 1);
  assert.strictEqual(notifications[0].type, 'escrow_created');
  console.log('✓ escrow Created → escrow_created');
}

// 2. Escrow Funded event maps to escrow_funded notification
{
  const event = {
    surface: 'escrow',
    event: 'Funded',
    args: { agreementId: '0xAg', receiptNonce: '0x1', amount: '1100' },
    block: '11',
    tx: '0xdef',
    logIndex: '0',
  };
  const notifications = mapEventToNotifications(event);
  assert.strictEqual(notifications.length, 1);
  assert.strictEqual(notifications[0].type, 'escrow_funded');
  console.log('✓ escrow Funded → escrow_funded');
}

// 3. Unknown event maps to no notifications
{
  const event = {
    surface: 'escrow',
    event: 'UnknownEvent',
    args: {},
    block: '12',
    tx: '0x123',
    logIndex: '0',
  };
  const notifications = mapEventToNotifications(event);
  assert.strictEqual(notifications.length, 0);
  console.log('✓ unknown event → no notifications');
}

// 4. Recipient resolution
{
  const args = { buyer: BUYER, seller: SELLER };
  const recipients = resolveRecipients('escrow_created', args);
  assert.strictEqual(recipients.length, 2);
  assert.ok(recipients.includes(BUYER.toLowerCase()));
  assert.ok(recipients.includes(SELLER.toLowerCase()));
  console.log('✓ recipient resolution');
}

// 5. Preference gating — all enabled by default
{
  const prefs = defaultPrefs();
  assert.strictEqual(shouldDeliver('escrow_created', prefs), true);
  assert.strictEqual(shouldDeliver('escrow_funded', prefs), true);
  console.log('✓ preference gating — all enabled by default');
}

// 6. Preference gating — muted category
{
  const prefs = { ...defaultPrefs(), [CATEGORIES.DEALS]: false };
  assert.strictEqual(shouldDeliver('escrow_created', prefs), false);
  assert.strictEqual(shouldDeliver('escrow_funded', prefs), true); // MONEY still enabled
  console.log('✓ preference gating — muted category');
}

// 7. Create notification from event
{
  const event = {
    surface: 'escrow',
    event: 'Created',
    args: { agreementId: '0xAg', fundedAmount: '1100', fee: '100', buyer: BUYER, seller: SELLER },
    block: '10',
    tx: '0xabc',
    logIndex: '0',
  };
  const notification = createNotification(event);
  assert.ok(notification);
  assert.strictEqual(notification.type, 'escrow_created');
  assert.strictEqual(notification.category, CATEGORIES.DEALS);
  assert.ok(notification.recipients.includes(BUYER.toLowerCase()));
  assert.ok(notification.recipients.includes(SELLER.toLowerCase()));
  assert.strictEqual(notification.read, false);
  console.log('✓ create notification from event');
}

// 8. Filter notifications for address
{
  const notifications = [
    { id: '1', type: 'escrow_created', recipients: [BUYER.toLowerCase(), SELLER.toLowerCase()], read: false },
    { id: '2', type: 'escrow_funded', recipients: [SELLER.toLowerCase()], read: false },
  ];
  const buyerNotifs = filterForAddress(notifications, BUYER);
  assert.strictEqual(buyerNotifs.length, 1);
  assert.strictEqual(buyerNotifs[0].id, '1');
  console.log('✓ filter notifications for address');
}

// 9. Mark as read
{
  const notifications = [
    { id: '1', type: 'escrow_created', recipients: [BUYER.toLowerCase()], read: false },
  ];
  const updated = markAsRead(notifications, BUYER);
  assert.strictEqual(updated[0].read, true);
  console.log('✓ mark as read');
}

// 10. Count unread
{
  const notifications = [
    { id: '1', type: 'escrow_created', recipients: [BUYER.toLowerCase()], read: false },
    { id: '2', type: 'escrow_funded', recipients: [BUYER.toLowerCase()], read: true },
  ];
  const count = countUnread(notifications, BUYER);
  assert.strictEqual(count, 1);
  console.log('✓ count unread');
}

// 11. Resolve prefs with defaults
{
  const userPrefs = { deals: false };
  const resolved = resolvePrefs(userPrefs);
  assert.strictEqual(resolved.deals, false);
  assert.strictEqual(resolved.money, true); // default
  console.log('✓ resolve prefs with defaults');
}

console.log('notify engine: OK (event mapping, recipients, preferences, filtering)');
