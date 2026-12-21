#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { helpText, parseOptions } from '../src/options.js';

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const controller = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => controller.abort(new Error(`Interrupted (${signal})`)));
}

async function describeFrames(directory, quality, context) {
  const { analyzeFrames } = await import('../src/analysis.js');
  const { path, count } = await analyzeFrames(directory, { ...context, quality });
  console.log(`Analyzed ${count} frames ${quality === 'codex' ? 'with Codex' : 'locally'}.`);
  console.log(path);
}

try {
  const options = parseOptions(process.argv.slice(2));
  const log = message => console.error(message);
  const context = { log, signal: controller.signal, version };
  if (options.help) console.log(helpText);
  else if (options.version) console.log(version);
  else if (options.prepareModel) {
    const { prepareModel } = await import('../src/model.js');
    const model = await prepareModel(options, context);
    console.log(`Verified model: ${model.file}`);
  } else if (options.analyzeOnly) {
    await describeFrames(options.analyzeOnly, options.analysisQuality, context);
  } else {
    const { runExtraction } = await import('../src/run.js');
    const { destination, statistics } = await runExtraction(options, context);
    console.log(`Saved ${statistics.selected_count} of ${statistics.sampled_count} sampled frames. ` +
      `Skipped for GPS: ${statistics.rejected_counts.gps_unavailable}. ${statistics.elapsed_seconds.toFixed(1)} s.`);
    console.log(destination);
    if (options.analyze) await describeFrames(destination, options.analysisQuality, context);
  }
} catch (error) {
  console.error(`frame-extractor: ${error.message}`);
  process.exitCode = controller.signal.aborted ? 130 : 1;
}
