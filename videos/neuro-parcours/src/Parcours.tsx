import {TransitionSeries} from '@remotion/transitions';
import {fade} from '@remotion/transitions/fade';
import {useVideoConfig} from 'remotion';
import {EndScene} from './scenes/EndScene';
import {ScreenScene} from './scenes/ScreenScene';
import {TitleScene} from './scenes/TitleScene';

export const Parcours: React.FC = () => {
  const {fps} = useVideoConfig();

  return (
    <TransitionSeries>
      <TransitionSeries.Sequence name="Titre" durationInFrames={90} premountFor={fps}>
        <TitleScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={fade()} timing={{getDurationInFrames: () => 12}} />
      <TransitionSeries.Sequence name="Accueil" durationInFrames={140} premountFor={fps}>
        <ScreenScene
          image="home.png"
          step="1"
          title="Connecter un wallet pour commencer"
          body="Le bouton cuivre, ou Select Wallet en haut à droite, ouvre le même choix."
          cursor={{x: 28, y: 68}}
        />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={fade()} timing={{getDurationInFrames: () => 12}} />
      <TransitionSeries.Sequence name="Phantom" durationInFrames={140} premountFor={fps}>
        <ScreenScene
          image="wallet.png"
          step="2"
          title="Choisir Phantom"
          body="Vous approuvez dans le wallet. NEURO ne reçoit pas la clé."
          cursor={{x: 50, y: 54}}
        />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={fade()} timing={{getDurationInFrames: () => 12}} />
      <TransitionSeries.Sequence name="Tableau de bord" durationInFrames={160} premountFor={fps}>
        <ScreenScene
          image="dashboard.png"
          step="3"
          title="Tableau de bord"
          body="Chat IA, Portefeuille, Vault, Historique. La voix est le premier onglet."
          cursor={{x: 18, y: 11}}
        />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={fade()} timing={{getDurationInFrames: () => 12}} />
      <TransitionSeries.Sequence name="Voix" durationInFrames={130} premountFor={fps}>
        <ScreenScene
          image="voice.png"
          step="4"
          title="Voix"
          body="Le même agent que le chat. L’orbe attend la phrase, le wallet reste la signature."
          cursor={{x: 50, y: 42}}
        />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={fade()} timing={{getDurationInFrames: () => 12}} />
      <TransitionSeries.Sequence name="Docs" durationInFrames={120} premountFor={fps}>
        <ScreenScene
          image="docs.png"
          step="5"
          title="Docs"
          body="L’architecture et SubGuard restent ici, hors de l’accueil."
          cursor={{x: 46, y: 8}}
        />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={fade()} timing={{getDurationInFrames: () => 12}} />
      <TransitionSeries.Sequence name="Fin" durationInFrames={90} premountFor={fps}>
        <EndScene />
      </TransitionSeries.Sequence>
    </TransitionSeries>
  );
};
