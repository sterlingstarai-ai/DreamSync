import { useEffect, useState } from 'react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import { cardToPng, downloadImage, renderShareCard, shareImage } from '../../lib/share/shareCard';
import analytics from '../../lib/adapters/analytics';

export default function ShareCardModal({ card, onClose }) {
  const [preview, setPreview] = useState(null);
  const [blob, setBlob] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (!card) return undefined;
    let disposed = false;
    let previewUrl;
    cardToPng(renderShareCard(card)).then(result => {
      if (disposed) return;
      previewUrl = URL.createObjectURL(result);
      setBlob(result);
      setPreview(previewUrl);
    }).catch(reason => { if (!disposed) setError(reason.message); });
    return () => {
      disposed = true;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [card]);

  const handleShare = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await shareImage(blob, card.title);
      if (result !== 'cancelled') {
        analytics.track('share_card', { share_method: result });
        setStatus(result === 'download' ? '이미지를 저장했습니다.' : '공유했습니다.');
      }
    } catch {
      setError('공유하지 못했습니다. 이미지 저장을 이용해주세요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen={!!card} onClose={onClose} title="공유 이미지" size="md"
      description="공유할 심볼과 요약을 확인해주세요. 꿈 원문과 계정 정보는 포함하지 않습니다."
      className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      footer={<>
        <Button variant="secondary" disabled={!blob || busy} onClick={() => {
          downloadImage(blob, 'dreamsync-card.png');
          setStatus('이미지를 저장했습니다.');
        }}>이미지 저장</Button>
        <Button disabled={!blob} loading={busy} onClick={handleShare}>이미지 공유</Button>
      </>}
    >
      {preview ? <img src={preview} alt={`${card.title} 공유 카드 미리보기`} className="mx-auto max-h-[44dvh] w-auto rounded-xl" />
        : <p role="status">{error ? '미리보기를 불러오지 못했습니다.' : '이미지를 만들고 있어요…'}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-[var(--status-error)]">{error}</p>}
      {status && <p role="status" className="mt-3 text-sm">{status}</p>}
    </Modal>
  );
}
