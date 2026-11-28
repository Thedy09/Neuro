import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';

export const TitleScene: React.FC = () => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 12], [0, 1], {extrapolateRight: 'clamp'});
  const y = interpolate(frame, [0, 16], [18, 0], {extrapolateRight: 'clamp'});

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#100E0C',
        color: '#F4EDE4',
        fontFamily: 'Inter, system-ui, sans-serif',
        justifyContent: 'center',
        padding: '0 140px',
      }}
    >
      <div style={{opacity, transform: `translateY(${y}px)`}}>
        <div
          style={{
            color: '#E07A3D',
            letterSpacing: 6,
            fontSize: 22,
            fontWeight: 600,
            textTransform: 'uppercase',
          }}
        >
          NEURO · Solana devnet
        </div>
        <h1
          style={{
            fontSize: 92,
            lineHeight: 1.02,
            margin: '22px 0 18px',
            fontWeight: 700,
            letterSpacing: -2,
          }}
        >
          D’abord le wallet.
          <br />
          Ensuite la navigation.
        </h1>
        <p style={{fontSize: 32, color: '#C9B8A6', margin: 0, maxWidth: 900}}>
          Le bouton cuivre ouvre Phantom. Une fois signé, la barre du haut mène au produit.
        </p>
      </div>
    </AbsoluteFill>
  );
};
