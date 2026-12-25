import { useApp } from './context';

export function HistoryList({ className }: { className: string }) {
  const { historyRef, onHistoryClick } = useApp();
  return (
    <div
      className={className}
      id="history"
      data-history
      ref={historyRef}
      onClick={onHistoryClick}
    ></div>
  );
}
