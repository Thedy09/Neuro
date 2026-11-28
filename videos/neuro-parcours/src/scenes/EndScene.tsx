import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';

export const EndScene: React.FC = () => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 12], [0, 1], {extrapolateRight: 'clamp'});

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#100E0C',
        color: '#F4EDE4',
        fontFamily: 'Inter, system-ui, sans-serif',
        justifyContent: 'center',
        padding: '0 140px',
        opacity,
      }}
    >
      <div style={{color: '#E07A3D', letterSpacing: 4, fontSize: 22, fontWeight: 600}}>
        CONNECTÉ
      </div>
      <h1 style={{fontSize: 78, margin: '16px 0', letterSpacing: -2, fontWeight: 700}}>
        Tableau de bord, Voix, Docs.
      </h1>
      <p style={{fontSize: 32, color: '#C9B8A6', margin: 0}}>neuro-gilt.vercel.app</p>
    </AbsoluteFill>
  );
};
