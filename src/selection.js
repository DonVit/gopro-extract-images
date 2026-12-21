export const TIME_EPSILON = 1e-9;

export async function* sampleFrames(frames, rate) {
  let origin;
  let previousTime = -Infinity;
  let nextTime = 0;
  for await (const frame of frames) {
    if (frame.time < previousTime || !Number.isFinite(frame.time)) {
      throw new Error('Video frames lack a usable presentation timeline');
    }
    previousTime = frame.time;
    origin ??= frame.time;
    const timestamp = frame.time - origin;
    if (timestamp < nextTime - TIME_EPSILON) continue;
    const gridIndex = (timestamp + Math.min(TIME_EPSILON, 0.25 / rate)) * rate;
    nextTime = Number.isSafeInteger(Math.floor(gridIndex)) ? (Math.floor(gridIndex) + 1) / rate : timestamp;
    yield { ...frame, timestamp, origin };
  }
}

function normalize(embedding) {
  let squared = 0;
  for (const value of embedding) squared += value * value;
  if (!(squared > 0 && Number.isFinite(squared))) throw new Error('The model returned an invalid image embedding');
  const length = Math.sqrt(squared);
  return Float64Array.from(embedding, value => value / length);
}

export class Selector {
  #history = [];

  constructor({ minInterval, historyWindow, similarityThreshold }) {
    this.minInterval = minInterval;
    this.window = historyWindow;
    this.threshold = similarityThreshold;
  }

  tooSoon(timestamp) {
    return timestamp - (this.#history.at(-1)?.timestamp ?? -Infinity) < this.minInterval - TIME_EPSILON;
  }

  consider(timestamp, vector) {
    if (this.tooSoon(timestamp)) return { rejection: 'minimum_interval' };
    const embedding = normalize(vector);
    const history = this.#history;
    let first = history.length - 1;
    if (this.window > 0) {
      while (first > 0 && timestamp - history[first - 1].timestamp <= this.window + TIME_EPSILON) first--;
    }
    if (first > 0) history.splice(0, first);

    let best = null;
    let match = null;
    for (const item of history) {
      let score = 0;
      for (let index = 0; index < embedding.length; index++) score += embedding[index] * item.embedding[index];
      if (1 - Math.abs(score) <= 1e-12) score = Math.sign(score);
      if (best === null || score >= best) {
        best = score;
        match = item.path;
      }
    }
    if (best !== null && best >= this.threshold) return { rejection: 'similarity' };
    return { best, match, accept: path => history.push({ timestamp, embedding, path }) };
  }
}
