import { Tilt } from './Tilt';

export function PhoneFrame({
  src,
  alt,
  className = '',
  width = 440,
  height = 956,
  priority = false,
  tilt = 4.2,
}: {
  src: string;
  alt: string;
  className?: string;
  width?: number;
  height?: number;
  priority?: boolean;
  tilt?: number;
}) {
  return (
    <Tilt className={`phone-tilt ${className}`.trim()} max={tilt}>
      <figure className="phone-mock">
        <div className="phone-body">
          <div className="phone-screen">
            <img
              src={src}
              alt={alt}
              width={width}
              height={height}
              loading={priority ? 'eager' : 'lazy'}
              decoding="async"
              draggable={false}
            />
          </div>
          <span className="phone-bevel" aria-hidden="true" />
        </div>
      </figure>
    </Tilt>
  );
}
