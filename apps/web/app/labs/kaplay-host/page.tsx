import KaplayHostDemo from '../../../components/v2/KaplayHostDemo';

export default async function KaplayHostLabPage({
  searchParams,
}: {
  searchParams: Promise<{ cartridge?: string | string[] }>;
}) {
  const query = await searchParams;
  const cartridge = Array.isArray(query.cartridge) ? query.cartridge[0] : query.cartridge;
  return <KaplayHostDemo initialCartridge={cartridge} />;
}
