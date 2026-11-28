import {Composition, Folder} from 'remotion';
import {Parcours} from './Parcours';
import {EndScene} from './scenes/EndScene';
import {ScreenScene} from './scenes/ScreenScene';
import {TitleScene} from './scenes/TitleScene';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="Parcours"
        component={Parcours}
        durationInFrames={798}
        fps={30}
        width={1920}
        height={1080}
      />
      <Folder name="Scenes">
        <Composition id="Titre" component={TitleScene} durationInFrames={90} fps={30} width={1920} height={1080} />
        <Composition
          id="Accueil"
          component={ScreenScene}
          durationInFrames={140}
          fps={30}
          width={1920}
          height={1080}
          defaultProps={{
            image: 'home.png',
            step: '1',
            title: 'Connecter un wallet pour commencer',
            body: 'Le bouton cuivre ouvre le choix du wallet.',
            cursor: {x: 28, y: 68},
          }}
        />
        <Composition
          id="Phantom"
          component={ScreenScene}
          durationInFrames={140}
          fps={30}
          width={1920}
          height={1080}
          defaultProps={{
            image: 'wallet.png',
            step: '2',
            title: 'Choisir Phantom',
            body: 'Vous approuvez dans le wallet.',
            cursor: {x: 50, y: 54},
          }}
        />
        <Composition id="Fin" component={EndScene} durationInFrames={90} fps={30} width={1920} height={1080} />
      </Folder>
    </>
  );
};
