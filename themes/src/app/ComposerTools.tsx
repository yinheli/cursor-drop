import { ComposerZoomToggle } from './ComposerZoomToggle';
import { SendSuffixControl } from './SendSuffixControl';

/** Adjacent but separate control groups: send suffix first, editor zoom second. */
export function ComposerTools() {
  return (
    <div className="composer-tools">
      <SendSuffixControl />
      <ComposerZoomToggle />
    </div>
  );
}
