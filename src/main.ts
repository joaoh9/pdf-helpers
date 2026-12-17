import '@fontsource-variable/dm-sans';
import './style.css';
import CompressWorker from './compress/worker?worker&inline';
import ConvertWorker from './convert/worker?worker&inline';
import type { ConvertRequest, ConvertResponse } from './convert/worker';
import type { ConversionMode } from './convert/docx';
import type { ParseKeys } from 'i18next';
import { PRESETS, type Preset } from './compress/ghostscript';
import type { CompressRequest, CompressResponse } from './compress/worker';
import { LANGUAGES, currentLanguage, formatBytes, i18next, initI18n } from './i18n';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const fileInput = $<HTMLInputElement>('file-input');
const dropzone = $<HTMLLabelElement>('dropzone');
const dropzoneTitle = $('dropzone-title');
const dropzoneHint = $('dropzone-hint');
const presetOptions = $('preset-options');
const runButton = $<HTMLButtonElement>('run-button');
const conversionOptions = $<HTMLFieldSetElement>('conversion-options');
const compressionOptions = $<HTMLFieldSetElement>('compression-options');
const languageSelect = $<HTMLSelectElement>('language-select');
const statusBox = $('status');
const result = $('result');
const download = $<HTMLAnchorElement>('download');

type Status = { kind: 'info' | 'error'; message: () => string };
type Outcome = { fileName: string; inputSize: number; outputSize: number };

let converting = location.hash !== '#compress';
let worker: Worker | undefined;

let selectedFile: File | undefined;
let status: Status | undefined;
let outcome: Outcome | undefined;
let downloadUrl: string | undefined;

function translateStaticText() {
  const t = i18next.t;
  document.documentElement.lang = currentLanguage();
  const tool = converting ? 'convert' : 'compress';
  $('title').textContent = t(`${tool}.title`);
  $('lede').textContent = t(`${tool}.lede`);
  document.title = `${t(`${tool}.title`)} · ${t('meta.title')}`;
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('meta.description'));
  for (const element of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    element.textContent = t(element.dataset.i18n as ParseKeys);
  }
  for (const element of document.querySelectorAll<HTMLElement>('[data-i18n-attr]')) {
    const [attribute, key] = element.dataset.i18nAttr!.split(':');
    element.setAttribute(attribute, t(key as ParseKeys));
  }
}

function renderPresets() {
  const checked = document.querySelector<HTMLInputElement>('input[name="preset"]:checked')?.value ?? 'ebook';
  presetOptions.replaceChildren(
    ...PRESETS.map((preset) => {
      const label = document.createElement('label');
      label.className = 'preset';
      const input = Object.assign(document.createElement('input'), {
        type: 'radio',
        name: 'preset',
        value: preset,
        checked: preset === checked,
      });
      const title = Object.assign(document.createElement('span'), {
        className: 'preset-label',
        textContent: i18next.t(`compress.presets.${preset}.label`),
      });
      const hint = Object.assign(document.createElement('span'), {
        className: 'preset-hint',
        textContent: i18next.t(`compress.presets.${preset}.hint`),
      });
      label.append(input, title, hint);
      return label;
    }),
  );
}

function render() {
  const t = i18next.t;

  dropzone.classList.toggle('has-file', Boolean(selectedFile));
  dropzone.classList.toggle('compress', !converting);
  dropzoneTitle.textContent = selectedFile?.name ?? t('file.drop');
  dropzoneHint.textContent = selectedFile ? formatBytes(selectedFile.size) : t('file.or');
  $('choose-text').textContent = selectedFile ? t('file.replace') : t('file.choose');
  conversionOptions.hidden = !converting;
  compressionOptions.hidden = converting;
  runButton.hidden = !selectedFile || Boolean(outcome);
  runButton.textContent = worker ? t('file.cancel') : t(converting ? 'convert.button' : 'compress.button');

  statusBox.hidden = !status;
  if (status) {
    statusBox.textContent = status.message();
    statusBox.dataset.kind = status.kind;
  }

  result.hidden = !outcome;
  if (outcome) {
    const stem = outcome.fileName.replace(/\.pdf$/i, '');
    download.textContent = t(converting ? 'convert.download' : 'compress.download');
    download.download = converting ? `${stem}.docx` : `${stem}-${t('compress.downloadSuffix')}.pdf`;
    $('sizes').hidden = converting;
    if (converting) return;
    const saved = outcome.inputSize - outcome.outputSize;
    const percent = new Intl.NumberFormat(currentLanguage(), { style: 'percent' }).format(saved / outcome.inputSize);
    $('size-before').textContent = formatBytes(outcome.inputSize);
    $('size-after').textContent = formatBytes(outcome.outputSize);
    $('size-saved').textContent = `${formatBytes(saved)} (${percent})`;
  }
}

function renderAll() {
  $('convert-link').setAttribute('aria-current', converting ? 'page' : 'false');
  $('compress-link').setAttribute('aria-current', converting ? 'false' : 'page');
  translateStaticText();
  renderPresets();
  render();
}

function resetJob() {
  worker?.terminate();
  worker = undefined;
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = undefined;
  download.removeAttribute('href');
  outcome = undefined;
  status = undefined;
}

window.addEventListener('hashchange', () => {
  resetJob();
  converting = location.hash !== '#compress';
  renderAll();
});
for (const options of [conversionOptions, compressionOptions]) {
  options.addEventListener('change', () => {
    resetJob();
    render();
  });
}

function selectFile(file: File | undefined) {
  if (!file) return;
  resetJob();
  fileInput.value = '';
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    selectedFile = undefined;
    status = { kind: 'error', message: () => i18next.t('file.notPdf', { name: file.name }) };
  } else {
    selectedFile = file;
  }
  render();
}

fileInput.addEventListener('change', () => selectFile(fileInput.files?.[0]));

for (const type of ['dragenter', 'dragover'] as const) {
  dropzone.addEventListener(type, (event) => {
    event.preventDefault();
    dropzone.classList.add('dragging');
  });
}
for (const type of ['dragleave', 'drop'] as const) {
  dropzone.addEventListener(type, () => dropzone.classList.remove('dragging'));
}
dropzone.addEventListener('drop', (event) => {
  event.preventDefault();
  selectFile(event.dataTransfer?.files[0]);
});

function failed(message: () => string) {
  resetJob();
  status = { kind: 'error', message };
  render();
}

function finish(file: File, output: BlobPart, message?: () => string) {
  resetJob();
  const type = converting
    ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    : 'application/pdf';
  const blob = new Blob([output], { type });
  downloadUrl = URL.createObjectURL(blob);
  download.href = downloadUrl;
  outcome = { fileName: file.name, inputSize: file.size, outputSize: blob.size };
  if (message) status = { kind: 'info', message };
  render();
}

runButton.addEventListener('click', async () => {
  if (worker) {
    resetJob();
    render();
    return;
  }
  if (!selectedFile) return;
  const file = selectedFile;
  const t = i18next.t;
  const failure = () => failed(() => t(converting ? 'convert.failed' : 'compress.workerCrashed'));
  let job: Worker | undefined;
  try {
    job = converting ? new ConvertWorker() : new CompressWorker();
    worker = job;
    job.onerror = () => {
      if (worker === job) failure();
    };
    status = { kind: 'info', message: () => t(converting ? 'convert.working' : 'compress.working') };
    render();
    const input = new Uint8Array(await file.arrayBuffer());
    if (worker !== job) return;

    if (converting) {
      const mode = conversionOptions.querySelector<HTMLInputElement>('input:checked')!.value as ConversionMode;
      job.onmessage = ({ data }: MessageEvent<ConvertResponse>) => {
        if (worker !== job) return;
        if (data.kind === 'progress') {
          status = { kind: 'info', message: () => t('convert.progress', { page: data.page, total: data.total }) };
          render();
        } else if (data.kind === 'error') {
          failed(() => t(`convert.${data.reason}`));
        } else {
          finish(file, data.output, () => mode === 'editable' && data.imagePages
            ? t('convert.fallback', { count: data.imagePages }) : t('convert.ready'));
        }
      };
      job.postMessage({ input, mode } satisfies ConvertRequest, [input.buffer]);
    } else {
      const preset = presetOptions.querySelector<HTMLInputElement>('input:checked')!.value as Preset;
      job.onmessage = ({ data }: MessageEvent<CompressResponse>) => {
        if (worker !== job) return;
        if (!data.ok) return failed(() => t('compress.failed', { error: data.error }));
        finish(file, data.output as BlobPart, data.usedOriginal ? () => t('compress.alreadyOptimized') : undefined);
      };
      job.postMessage({ input, preset } satisfies CompressRequest, [input.buffer]);
    }
  } catch {
    if (job === worker) failure();
  }
});

$('offline').hidden = !import.meta.env.PROD || location.protocol === 'file:';

await initI18n();

languageSelect.replaceChildren(
  ...LANGUAGES.map(({ code, name }) => new Option(name, code, false, code === currentLanguage())),
);
languageSelect.addEventListener('change', () => i18next.changeLanguage(languageSelect.value));
i18next.on('languageChanged', renderAll);

renderAll();
