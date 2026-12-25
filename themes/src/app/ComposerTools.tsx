import { ComposerZoomToggle } from './ComposerZoomToggle';
import { SendSuffixControl } from './SendSuffixControl';

export function ComposerTools() {
  return (
    <div className="composer-tools">
      <SendSuffixControl />
      <ComposerZoomToggle />
    </div>
  );
}
