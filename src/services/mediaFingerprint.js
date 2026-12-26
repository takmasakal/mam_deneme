const fs = require('fs');
const path = require('path');

function getTechnicalInfoFingerprint(filePath) {
  const target = String(filePath || '').trim();
  if (!target) return '';
  try {
    const stat = fs.statSync(target);
    if (!stat.isFile()) return '';
    return `${path.resolve(target)}\u001f${stat.size}\u001f${stat.mtimeMs}`;
  } catch (_error) {
    return '';
  }
}

module.exports = { getTechnicalInfoFingerprint };
