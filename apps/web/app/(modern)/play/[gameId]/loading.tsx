import {PlayLoadingStage} from '../../../../components/v2/PlayLoadingStage';

export default function PlayGameLoading() {
  return (
    <PlayLoadingStage
      title="Booting cartridge…"
      statusText="Loading verified cartridge and preparing the handheld display."
    />
  );
}
