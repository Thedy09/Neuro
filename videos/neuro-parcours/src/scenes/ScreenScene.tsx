import {AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame} from 'remotion';

export type ScreenSceneProps = {
  image: string;
  step: string;
  title: string;
  body: string;
  cursor: {x: number; y: number};
};

export const ScreenScene: React.FC<ScreenSceneProps> = ({
  image,
  step,
  title,
  body,
  cursor,
}) => {
  const frame = useCurrentFrame();
  const enter = interpolate(frame, [0, 10], [0, 1], {extrapolateRight: 'clamp'});
  const pulse = 1 + Math.sin(frame / 6) * 0.08;

  return (
    <AbsoluteFill style={{backgroundColor: '#100E0C', fontFamily: 'Inter, system-ui, sans-serif'}}>
      <Img
        src={staticFile(image)}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          objectPosition: 'top center',
          opacity: enter,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: `${cursor.x}%`,
          top: `${cursor.y}%`,
          width: 28,
          height: 28,
          marginLeft: -14,
          marginTop: -14,
          borderRadius: 999,
          border: '3px solid #E07A3D',
          background: 'rgba(224,122,61,0.25)',
          transform: `scale(${pulse})`,
          boxShadow: '0 0 0 10px rgba(224,122,61,0.15)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 48,
          right: 48,
          bottom: 40,
          display: 'flex',
          gap: 22,
          alignItems: 'flex-end',
          background: 'rgba(16,14,12,0.88)',
          border: '1px solid rgba(224,122,61,0.45)',
          borderRadius: 18,
          padding: '22px 28px',
          opacity: enter,
        }}
      >
        <div
          style={{
            color: '#100E0C',
            background: '#E07A3D',
            fontWeight: 700,
            fontSize: 22,
            borderRadius: 999,
            minWidth: 54,
            height: 54,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {step}
        </div>
        <div>
          <div style={{color: '#F4EDE4', fontSize: 34, fontWeight: 700, letterSpacing: -0.5}}>
            {title}
          </div>
          <div style={{color: '#C9B8A6', fontSize: 22, marginTop: 4}}>{body}</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
