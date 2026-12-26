const assert = require('assert');
const { createAdminSystemHealthModule } = require('../public/admin-system-health');

function element() {
  const listeners = {};
  return {
    textContent: '',
    innerHTML: '',
    addEventListener(type, handler) {
      listeners[type] = handler;
    },
    dispatch(type, event) {
      return listeners[type]?.(event);
    }
  };
}

async function run() {
  global.BroadcastChannel = undefined;
  const calls = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const responses = {
    '/api/admin/workflow-tracking': { totals: { total_active: 7, total_all: 9 } },
    '/api/admin/ffmpeg-health': { ffmpegOk: true, ffprobeOk: true },
    '/api/admin/system-health': {
      services: {
        app: { ok: true },
        postgres: { ok: true },
        elasticsearch: { ok: true },
        keycloak: { ok: true },
        oauth2Proxy: { ok: true }
      },
      jobs: {},
      disk: {},
      integrity: {},
      recentJobs: {},
      mediaJobs: [
        {
          jobId: 'job-1',
          jobType: 'subtitle',
          assetTitle: 'Sample video',
          status: 'running',
          progress: 52,
          progressPhase: 'transcribing',
          updatedAt: new Date().toISOString(),
          cancelable: true
        },
        {
          jobId: 'job-2',
          jobType: 'video_ocr',
          assetTitle: 'Older OCR',
          status: 'failed',
          progress: 60,
          updatedAt: new Date(Date.now() - (2 * 24 * 60 * 60 * 1000)).toISOString()
        },
        {
          jobId: 'job-3',
          jobType: 'subtitle',
          assetTitle: 'Old subtitle',
          status: 'completed',
          progress: 100,
          updatedAt: new Date(Date.now() - (3 * 24 * 60 * 60 * 1000)).toISOString()
        },
        {
          jobId: 'job-4',
          jobType: 'photo_ocr',
          assetTitle: 'Attached image OCR',
          status: 'completed',
          progress: 100,
          updatedAt: new Date().toISOString()
        },
        {
          jobId: 'audit:upload-1',
          jobType: 'asset_upload',
          assetTitle: 'New upload.mp4',
          actor: 'erinç',
          status: 'running',
          progress: 20,
          progressPhase: 'generating_proxy',
          updatedAt: new Date().toISOString(),
          cancelable: true
        },
        {
          jobId: 'audit:download-1',
          jobType: 'asset_download',
          assetTitle: 'Downloaded.pdf',
          actor: 'maestro',
          status: 'completed',
          progress: 100,
          updatedAt: new Date().toISOString()
        },
        {
          jobId: 'proxy-1',
          jobType: 'proxy',
          assetTitle: 'Proxy video.mp4',
          status: 'completed',
          progress: 100,
          updatedAt: new Date().toISOString()
        }
      ]
    },
    '/api/admin/runtime-diagnostics?limit=100&mediaJobDays=5': { activeUsers: [], errors: [], failedJobs: [{ jobType: 'subtitle', message: 'Failed subtitle' }] },
    '/api/admin/runtime-diagnostics?limit=100&mediaJobDays=1': { activeUsers: [], errors: [], failedJobs: [] }
  };
  responses['/api/admin/system-health?mediaJobDays=5'] = responses['/api/admin/system-health'];
  responses['/api/admin/system-health?mediaJobDays=1'] = responses['/api/admin/system-health'];
  responses['/api/admin/system-health?mediaJobDays=1&refresh=1'] = responses['/api/admin/system-health'];
  responses['/api/admin/system-health?mediaJobDays=5&refresh=1'] = responses['/api/admin/system-health'];
  const elements = {
    ffmpegHealth: element(),
    systemHealthRows: element(),
    systemJobStatus: element(),
    overviewActiveAssets: element(),
    overviewTotalAssets: element(),
    overviewSystemHealth: element(),
    overviewSystemHealthSub: element(),
    overviewOpenErrors: element(),
    overviewOpenErrorsSub: element()
  };
  const jobsPanel = element();
  const refreshButton = { disabled: false, setAttribute() {} };
  elements.systemJobStatus.closest = selector => selector === '.jobs-panel' ? jobsPanel : null;
  jobsPanel.querySelector = selector => selector === '.mediaJobsRefreshBtn' ? refreshButton : null;
  let failHealth = false;
  let diagnosticsRenders = 0;
  const module = createAdminSystemHealthModule({
    api: async (path) => {
      calls.push(path);
      await gate;
      if (failHealth && path.startsWith('/api/admin/system-health')) throw new Error('offline');
      return responses[path];
    },
    t: (key) => key,
    escapeHtml: (value) => String(value ?? ''),
    formatDateTime: () => '-',
    renderRuntimeDiagnostics: () => {
      diagnosticsRenders += 1;
    },
    elements
  });

  const first = module.refresh();
  const concurrent = module.refresh();
  release();
  const [firstValue, concurrentValue] = await Promise.all([first, concurrent]);
  assert.strictEqual(firstValue, concurrentValue, 'concurrent refreshes share one request');
  assert.strictEqual(calls.length, 4, 'each health endpoint is called once');
  assert.strictEqual(elements.overviewActiveAssets.textContent, '7');
  assert.strictEqual(elements.overviewSystemHealth.textContent, 'OK');
  assert(elements.systemHealthRows.innerHTML.includes('health_services'));
  assert(elements.systemJobStatus.innerHTML.includes('media-jobs-table'));
  assert(elements.systemJobStatus.innerHTML.includes('data-filter-key="jobType"'));
  assert(elements.systemJobStatus.innerHTML.includes('data-filter-value="photo_ocr"'));
  assert(/<th><div class="media-job-column-filter"><details class="media-job-filter-menu">/.test(elements.systemJobStatus.innerHTML));
  assert(elements.systemJobStatus.innerHTML.includes('<summary aria-label="health_job_type">health_job_type_short</summary>'));
  assert(elements.systemJobStatus.innerHTML.includes('<summary aria-label="health_job_status">health_job_status</summary>'));
  assert(!elements.systemJobStatus.innerHTML.includes('<span>health_job_type</span>'));
  assert(!elements.systemJobStatus.innerHTML.includes('<span>health_job_status</span>'));
  assert.strictEqual(refreshButton.title, 'health_job_refresh');
  assert(elements.systemJobStatus.innerHTML.includes('52%'));
  assert(elements.systemJobStatus.innerHTML.includes('mediaJobCancelBtn'));
  assert(elements.systemJobStatus.innerHTML.includes('data-job-id="audit:upload-1"'));
  assert(elements.systemJobStatus.innerHTML.includes('health_asset_upload_jobs'));
  assert(elements.systemJobStatus.innerHTML.includes('health_asset_download_jobs'));
  assert(elements.systemJobStatus.innerHTML.includes('New upload.mp4'));
  assert(elements.systemJobStatus.innerHTML.includes('Downloaded.pdf'));
  assert(elements.systemJobStatus.innerHTML.includes('health-proxy-generated'));
  assert(elements.systemJobStatus.innerHTML.includes('health_job_proxy_generated'));
  assert(elements.systemJobStatus.innerHTML.includes('Proxy video.mp4'));
  assert(elements.systemJobStatus.innerHTML.includes('erinç'));
  assert(elements.systemJobStatus.innerHTML.includes('health_job_status_running'));
  assert(elements.systemJobStatus.innerHTML.includes('health_job_phase_generating_proxy'));
  assert.strictEqual(diagnosticsRenders, 1);
  assert(calls.includes('/api/admin/runtime-diagnostics?limit=100&mediaJobDays=5'));
  assert.strictEqual(module.jobTypeLabel('subtitle'), 'health_subtitle_jobs');

  const filterChange = (key, value) => jobsPanel.dispatch('change', {
    target: {
      dataset: { mediaJobFilter: key },
      value,
      closest: () => ({ dataset: { mediaJobFilter: key }, value })
    }
  });
  const filterOptionClick = (key, value) => jobsPanel.dispatch('click', {
    target: {
      dataset: { filterKey: key, filterValue: value },
      closest: (selector) => selector === '.mediaJobFilterOption'
        ? { dataset: { filterKey: key, filterValue: value }, closest: () => null }
        : null
    }
  });
  filterOptionClick('jobType', 'video_ocr');
  assert(elements.systemJobStatus.innerHTML.includes('Older OCR'));
  assert(!elements.systemJobStatus.innerHTML.includes('Sample video'));
  filterOptionClick('jobType', 'asset_upload');
  assert(elements.systemJobStatus.innerHTML.includes('New upload.mp4'));
  assert(!elements.systemJobStatus.innerHTML.includes('Downloaded.pdf'));
  filterOptionClick('jobType', 'all');
  filterOptionClick('jobType', 'photo_ocr');
  assert(elements.systemJobStatus.innerHTML.includes('Attached image OCR'));
  assert(elements.systemJobStatus.innerHTML.includes('health_photo_ocr_jobs'));
  filterOptionClick('jobType', 'all');
  filterOptionClick('status', 'completed');
  assert(elements.systemJobStatus.innerHTML.includes('Old subtitle'));
  assert(!elements.systemJobStatus.innerHTML.includes('Older OCR'));
  filterOptionClick('status', 'cancelled');
  assert(elements.systemJobStatus.innerHTML.includes('media-jobs-table'));
  assert(elements.systemJobStatus.innerHTML.includes('media-jobs-empty-row'));
  filterOptionClick('status', 'all');
  await filterChange('days', '1');
  assert(elements.systemJobStatus.innerHTML.includes('Sample video'));
  assert(!elements.systemJobStatus.innerHTML.includes('Older OCR'));

  await module.refresh({ force: false });
  assert.strictEqual(calls.length, 8, 'cached language rerender does not call APIs after day reload');
  assert.strictEqual(diagnosticsRenders, 3);

  module.clear();
  await module.refresh();
  assert.strictEqual(calls.length, 12, 'clear causes all endpoints to reload');

  const clickRefresh = () => jobsPanel.dispatch('click', {
    target: { closest: selector => selector === '.mediaJobsRefreshBtn' ? refreshButton : null }
  });
  const refreshing = clickRefresh();
  assert.strictEqual(refreshButton.disabled, true);
  await clickRefresh();
  await refreshing;
  assert.strictEqual(refreshButton.disabled, false);
  assert.strictEqual(calls.length, 16, 'refresh button reloads all health endpoints');
  assert(calls.includes('/api/admin/system-health?mediaJobDays=1&refresh=1'), 'refresh button bypasses server health cache');
  assert(calls.includes('/api/admin/runtime-diagnostics?limit=100&mediaJobDays=1'));

  failHealth = true;
  await clickRefresh();
  assert.strictEqual(refreshButton.disabled, false);
  failHealth = false;
  responses['/api/admin/system-health'].mediaJobs[0].progress = 73;
  await clickRefresh();
  assert.strictEqual(calls.length, 24);
  assert(elements.systemJobStatus.innerHTML.includes('73%'));
  assert.strictEqual(refreshButton.disabled, false);
  console.log('admin system health tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
