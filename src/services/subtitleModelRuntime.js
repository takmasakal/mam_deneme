const ONNX_SUBTITLE_MODELS = new Set(['parakeet-tdt-0.6b-v3', 'qwen3-asr-0.6b']);

function subtitleBackendForModel(model, requestedBackend) {
  if (ONNX_SUBTITLE_MODELS.has(model)) return 'sherpa-onnx';
  if (model === 'large-v3-turbo') return 'whisper';
  return String(requestedBackend || '').trim().toLowerCase() === 'whisperx' ? 'whisperx' : 'whisper';
}

function subtitleTranscriptionScript(backend) {
  if (backend === 'sherpa-onnx') return 'transcribe_onnx.py';
  if (backend === 'whisperx') return 'transcribe_whisperx.py';
  return 'transcribe_whisper.py';
}

module.exports = { subtitleBackendForModel, subtitleTranscriptionScript };
