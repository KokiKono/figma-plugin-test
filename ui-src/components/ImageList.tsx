import type { FigmaImage } from '../types';

interface ImageListProps {
  images: FigmaImage[];
}

export function ImageList({ images }: ImageListProps) {
  if (images.length === 0) return null;

  return (
    <div className="image-list-section">
      <div className="image-list-header">
        <span className="section-label" style={{ marginBottom: 0 }}>
          エクスポート済み画像
        </span>
        <span className="image-count-badge">{images.length}枚</span>
      </div>
      <div className="image-list">
        {images.map(img => (
          <div
            key={img.nodeId}
            className="image-thumb"
            title={`${img.nodeName}\n→ ${img.fileName}`}
          >
            <img
              src={`data:image/png;base64,${img.data}`}
              alt={img.nodeName}
            />
            <div className="image-thumb-label">{img.fileName}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
