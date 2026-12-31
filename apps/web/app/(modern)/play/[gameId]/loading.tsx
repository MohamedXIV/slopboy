import { PlayLoadingStage } from '../../../../components/v2/PlayLoadingStage';

export default function PlayGameLoading() {
  return (
    <PlayLoadingStage
      title="Loading cartridge…"
      statusText="Preparing handheld runtime…"
    />
  );
}
