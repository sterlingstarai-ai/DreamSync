/** Share cards use explicitly selected fields, never a serialized record or account ID. */
const escapeXml = (value) => String(value ?? '').replace(/[<>&"']/g, char => ({
  '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
}[char]));
const short = (value, limit = 22) => Array.from(String(value ?? '')).slice(0, limit).join('');
const text = (x, y, value, size = 28, fill = '#1d1d1f', weight = 400) =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}">${escapeXml(value)}</text>`;

export function buildWeeklyShareCard({ period, dreamCount, averageCondition, days = [], symbols = [] }) {
  return {
    title: '나의 일주일',
    subtitle: short(period, 40),
    summary: `꿈 ${Number(dreamCount) || 0}개 · 평균 컨디션 ${Number(averageCondition) || 0}/5`,
    labels: symbols.slice(0, 4).map(symbol => short(symbol.name, 10)),
    days: days.slice(0, 7).map(day => ({
      label: short(day.dayName, 3),
      value: Number.isFinite(day.condition) ? Math.max(0, Math.min(5, day.condition)) : null,
    })),
    footer: '기록에서 발견한 작은 패턴',
  };
}

export function buildDreamShareCard(dream) {
  const analysis = dream.analysis || {};
  return {
    title: '꿈이 남긴 조각들',
    subtitle: 'DreamSync 꿈 기록',
    summary: '꿈에서 발견한 심볼을 모아봤어요.',
    labels: (analysis.symbols || []).slice(0, 4).map(symbol => short(symbol.name, 10)),
    // Interpretations can quote the original dream or name people. Exclude that free text.
    days: [],
    footer: '꿈 원문과 계정 정보는 담지 않았어요',
  };
}

export function renderShareCard(card) {
  const labels = card.labels.filter(Boolean).map((label, index) => {
    const x = 60 + (index % 2) * 298;
    const y = 600 + Math.floor(index / 2) * 60;
    return `<rect x="${x}" y="${y - 32}" width="280" height="46" rx="23" fill="#eceae4"/>${text(x + 20, y, label, 25)}`;
  }).join('');
  const chart = card.days.length ? card.days.map((day, index) => {
    const x = 74 + index * 82;
    const height = day.value === null ? 4 : day.value * 35;
    return `<rect x="${x}" y="${492 - height}" width="42" height="${height}" rx="8" fill="${day.value === null ? '#eceae4' : '#0069d9'}"/>${text(x + 3, 531, day.label, 22)}${day.value === null ? '' : text(x + 9, 478 - height, day.value, 22)}`;
  }).join('') : `${text(64, 397, '한 번의 기록,', 48, '#f5f5f7', 600)}${text(64, 465, '나를 돌아보는 시간.', 44, '#f5f5f7', 600)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="900" viewBox="0 0 720 900"><rect width="720" height="900" rx="32" fill="#f4f3ef"/><g font-family="-apple-system, BlinkMacSystemFont, Arial, sans-serif">${text(60, 80, 'DreamSync', 28, '#0069d9', 700)}${text(60, 160, card.title, 52, '#1d1d1f', 700)}${text(60, 210, card.subtitle, 25, '#646468')}${text(60, 269, card.summary, 27)}${card.days.length ? '' : '<rect x="44" y="310" width="632" height="232" rx="24" fill="#131722"/>'}${chart}${labels}${text(60, 758, card.footer, 24, '#646468')}<path d="M60 793H660" stroke="#d4d1cb"/>${text(60, 840, 'dreamsync-app.vercel.app/shared', 23, '#0069d9')}</g></svg>`;
}

export async function cardToPng(svg) {
  if (document.fonts?.ready) await document.fonts.ready;
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('공유 이미지를 만들 수 없습니다.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 900;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('이미지 저장을 지원하지 않는 브라우저입니다.');
    context.drawImage(img, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob(blob => blob
      ? resolve(blob) : reject(new Error('이미지 변환에 실패했습니다.')), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function downloadImage(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function shareImage(blob, title) {
  const file = new File([blob], 'dreamsync-card.png', { type: 'image/png' });
  if (!navigator.share || !navigator.canShare?.({ files: [file] })) {
    downloadImage(blob, 'dreamsync-card.png');
    return 'download';
  }
  try {
    await navigator.share({ title, files: [file] });
    return 'share';
  } catch (error) {
    if (error.name === 'AbortError') return 'cancelled';
    throw error;
  }
}
