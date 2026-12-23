"use strict";

function encodeQr(text) {
  const VERSIONS = [
    { total: 26, ecc: 7, blocks: 1 },
    { total: 44, ecc: 10, blocks: 1 },
    { total: 70, ecc: 15, blocks: 1 },
    { total: 100, ecc: 20, blocks: 1 },
    { total: 134, ecc: 26, blocks: 1 },
    { total: 172, ecc: 18, blocks: 2 },
    { total: 196, ecc: 20, blocks: 2 },
    { total: 242, ecc: 24, blocks: 2 },
    { total: 292, ecc: 30, blocks: 2 },
    { total: 346, ecc: 18, blocks: 4 },
  ];
  const MASKS = [
    (x, y) => (x + y) % 2,
    (x, y) => y % 2,
    (x) => x % 3,
    (x, y) => (x + y) % 3,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
    (x, y) => ((x * y) % 2) + ((x * y) % 3),
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
  ];

  const bytes = Array.from(new TextEncoder().encode(text));
  const index = VERSIONS.findIndex(
    ({ total, ecc, blocks }, i) => bytes.length + (i < 9 ? 2 : 3) <= total - ecc * blocks
  );
  if (index < 0) throw new RangeError("Data too long");

  const version = index + 1;
  const size = version * 4 + 17;
  const { total, ecc, blocks } = VERSIONS[index];
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const reserved = modules.map((row) => row.slice());

  const bitAt = (value, i) => ((value >>> i) & 1) === 1;

  function dataCodewords() {
    const hex = (value, length) => value.toString(16).padStart(length, "0");
    const count = hex(bytes.length, version < 10 ? 2 : 4);
    const digits = `4${count}${bytes.map((byte) => hex(byte, 2)).join("")}0`;
    const data = digits.match(/../g).map((pair) => parseInt(pair, 16));
    for (let pad = 0xec; data.length < total - ecc * blocks; pad ^= 0xec ^ 0x11) data.push(pad);
    return data;
  }

  function multiply(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }

  function divisor() {
    const result = new Array(ecc).fill(0);
    result[ecc - 1] = 1;
    let root = 1;
    for (let i = 0; i < ecc; i++) {
      for (let j = 0; j < ecc; j++) {
        result[j] = multiply(result[j], root) ^ (result[j + 1] || 0);
      }
      root = multiply(root, 2);
    }
    return result;
  }

  function remainder(data, coefficients) {
    const result = new Array(ecc).fill(0);
    data.forEach((byte) => {
      const factor = byte ^ result.shift();
      result.push(0);
      coefficients.forEach((coefficient, i) => {
        result[i] ^= multiply(coefficient, factor);
      });
    });
    return result;
  }

  function interleave(list) {
    const result = [];
    for (let i = 0; i < list[list.length - 1].length; i++) {
      list.forEach((block) => {
        if (i < block.length) result.push(block[i]);
      });
    }
    return result;
  }

  function addErrorCorrection(data) {
    const shortLength = Math.floor(total / blocks) - ecc;
    const shortCount = blocks - (total % blocks);
    const coefficients = divisor();
    const dataBlocks = [];
    let start = 0;
    for (let i = 0; i < blocks; i++) {
      const end = start + shortLength + (i < shortCount ? 0 : 1);
      dataBlocks.push(data.slice(start, end));
      start = end;
    }
    const eccBlocks = dataBlocks.map((block) => remainder(block, coefficients));
    return interleave(dataBlocks).concat(interleave(eccBlocks));
  }

  function withCheckBits(value, length, polynomial) {
    let rest = value;
    for (let i = 0; i < length; i++) {
      rest = (rest << 1) ^ ((rest >>> (length - 1)) * polynomial);
    }
    return (value << length) | rest;
  }

  function reserve(x, y, dark) {
    modules[y][x] = dark;
    reserved[y][x] = true;
  }

  function drawSquare(centerX, centerY, rings) {
    const radius = rings.length - 1;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = centerX + dx;
        const y = centerY + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) {
          reserve(x, y, rings[Math.max(Math.abs(dx), Math.abs(dy))]);
        }
      }
    }
  }

  function drawFormat(mask) {
    const bits = withCheckBits(8 | mask, 10, 0x537) ^ 0x5412;
    const near = [0, 1, 2, 3, 4, 5, 7, 8];
    for (let i = 0; i < 15; i++) {
      const dark = bitAt(bits, i);
      if (i < 8) {
        reserve(8, near[i], dark);
        reserve(size - 1 - i, 8, dark);
      } else {
        reserve(near[14 - i], 8, dark);
        reserve(8, size - 15 + i, dark);
      }
    }
    reserve(8, size - 8, true);
  }

  function drawVersion() {
    const bits = withCheckBits(version, 12, 0x1f25);
    for (let i = 0; i < 18; i++) {
      const far = size - 11 + (i % 3);
      const near = Math.floor(i / 3);
      reserve(far, near, bitAt(bits, i));
      reserve(near, far, bitAt(bits, i));
    }
  }

  function drawPatterns() {
    const finder = [true, true, false, true, false];
    const alignment = [true, false, true];
    const middle = (size - 1) / 2;
    const last = size - 7;

    for (let i = 0; i < size; i++) {
      reserve(6, i, i % 2 === 0);
      reserve(i, 6, i % 2 === 0);
    }
    drawSquare(3, 3, finder);
    drawSquare(size - 4, 3, finder);
    drawSquare(3, size - 4, finder);
    if (version > 1) drawSquare(last, last, alignment);
    if (version > 6) {
      drawSquare(middle, 6, alignment);
      drawSquare(6, middle, alignment);
      drawSquare(middle, middle, alignment);
      drawSquare(last, middle, alignment);
      drawSquare(middle, last, alignment);
      drawVersion();
    }
    drawFormat(0);
  }

  function drawData(codewords) {
    let i = 0;
    for (let right = size - 1; right > 0; right -= 2) {
      if (right === 6) right = 5;
      const upward = ((right + 1) & 2) === 0;
      for (let step = 0; step < size; step++) {
        const y = upward ? size - 1 - step : step;
        for (let x = right; x > right - 2; x--) {
          if (!reserved[y][x] && i < codewords.length * 8) {
            modules[y][x] = bitAt(codewords[i >>> 3], 7 - (i & 7));
            i++;
          }
        }
      }
    }
  }

  function toggleMask(mask) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (!reserved[y][x] && MASKS[mask](x, y) === 0) modules[y][x] = !modules[y][x];
      }
    }
  }

  function linePenalty(line) {
    const runs = [0];
    let color = false;
    line.forEach((dark) => {
      if (dark !== color) runs.push(0);
      color = dark;
      runs[runs.length - 1]++;
    });
    let score = 0;
    runs.forEach((run) => {
      if (run >= 5) score += run - 2;
    });

    if (color) runs.push(0);
    runs[0] += size;
    runs[runs.length - 1] += size;
    for (let i = 6; i < runs.length; i += 2) {
      const [before, a, b, c, d, e, after] = runs.slice(i - 6, i + 1);
      if (a === b && a * 3 === c && a === d && a === e) {
        if (before >= a * 4 && after >= a) score += 40;
        if (after >= a * 4 && before >= a) score += 40;
      }
    }
    return score;
  }

  function penalty() {
    let score = 0;
    let darkCount = 0;
    for (let i = 0; i < size; i++) {
      score += linePenalty(modules[i]) + linePenalty(modules.map((row) => row[i]));
      darkCount += modules[i].filter(Boolean).length;
    }
    for (let y = 1; y < size; y++) {
      for (let x = 1; x < size; x++) {
        const dark = modules[y][x];
        if (dark === modules[y][x - 1] && dark === modules[y - 1][x] && dark === modules[y - 1][x - 1]) {
          score += 3;
        }
      }
    }
    const area = size * size;
    return score + (Math.ceil(Math.abs(darkCount * 20 - area * 10) / area) - 1) * 10;
  }

  drawPatterns();
  drawData(addErrorCorrection(dataCodewords()));

  const scores = MASKS.map((_, mask) => {
    toggleMask(mask);
    drawFormat(mask);
    const score = penalty();
    toggleMask(mask);
    return score;
  });
  const best = scores.indexOf(Math.min(...scores));
  toggleMask(best);
  drawFormat(best);

  return { size, modules };
}
