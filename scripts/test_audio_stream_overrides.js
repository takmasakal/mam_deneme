const assert = require('assert');

const { applyAudioStreamOverrides, canEditAudioStreamLanguage } = require('../src/routes/assets');

const detected = [{
  order: 0,
  index: 1,
  language: 'eng',
  title: '',
  layoutLabel: 'Stereo',
  codec: 'opus',
  label: 'A1 • ENG • Stereo • opus'
}];

const corrected = applyAudioStreamOverrides(detected, [{ index: 1, language: 'tur' }]);
assert.strictEqual(corrected[0].language, 'tur');
assert.strictEqual(corrected[0].label, 'A1 • TUR • Stereo • opus');
assert.strictEqual(detected[0].language, 'eng', 'detected metadata must not be mutated');

const accessService = { canManageAssetVisibility: (_row, context) => Boolean(context.managesAssetGroup) };
assert.strictEqual(canEditAudioStreamLanguage({}, { isSuperAdmin: true }, accessService), true);
assert.strictEqual(canEditAudioStreamLanguage({}, { canAccessAdmin: true }, accessService), true);
assert.strictEqual(canEditAudioStreamLanguage({}, {
  groupAdminAssignments: [{ groupName: 'news' }],
  managesAssetGroup: true
}, accessService), true);
assert.strictEqual(canEditAudioStreamLanguage({}, {
  groupAdminAssignments: [{ groupName: 'news' }],
  managesAssetGroup: false
}, accessService), false, 'group administrators may only edit assets in their managed scope');
assert.strictEqual(canEditAudioStreamLanguage({}, {}, accessService), false);

console.log('audio stream override tests passed');
