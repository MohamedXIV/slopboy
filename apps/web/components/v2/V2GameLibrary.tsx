'use client';

import {useEffect,useMemo,useState} from 'react';
import Link from 'next/link';
import {Alert,Button,Card,Chip,Input,Spinner,TextField} from '@heroui/react';
import {listOfflineGames,type InstalledGame} from './offline-install';
import {listLocalSaveGameIds} from './local-save-discovery';
import LocalGameSaves from './LocalGameSaves';
import CloudGameBackups from './CloudGameBackups';
import {getBrowserHistory,formatActiveTime,type GameHistory} from './library-history';
import V2CartridgeArt from './V2CartridgeArt';
import {useV2Theme} from './V2AppShell';
import {V2ActionLink,V2TextLink} from './V2RouteControls';
import {listLocalSnapshots,saveLocalSnapshot,restoreLocalSnapshot,deleteLocalSnapshot,LOCAL_SNAPSHOT_SLOTS,
  type LocalSnapshot} from './local-save-slots';
import OfflineInstallControl from './OfflineInstallControl';
import {
  DEVICE_CATALOG,
  ENGINE_CATALOG,
  getDeviceMeta,
  getEngineMeta,
  getPrimaryDeviceColorCount,
  getPrimaryDevicePixels,
  getSupportedDevices,
  normalizeDeviceId,
  normalizeEngineId,
  type DeviceId,
  type EngineId,
} from './library-devices';
import {clearGameRating,submitGameRating} from './library-ratings';
import {
  CartridgeIcon,
  GamepadIcon,
  PlayIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from '../auth/DashboardIcons';
import '../auth/dashboard-studio.css';
import './v2-library.css';

type SortOption =
  | 'featured'
  | 'rating'
  | 'most-played'
  | 'newest'
  | 'colors-desc'
  | 'title-asc'
  | 'title-desc';

type PublicGame = {
  kind: 'catalog';
  gameId: string;
  title: string;
  genre: string;
  description: string;
  playable: boolean;
  engineId: EngineId;
  primaryDevice: DeviceId;
  supportedDevices: readonly DeviceId[];
  createdAt: string | null;
  updatedAt: string | null;
  averageRating: number;
  ratingCount: number;
  userRating: number | null;
  playCount: number;
  totalPlaytimeMs: number;
};

type CatalogRow = {
  id: string;
  title: string;
  genre: string;
  description: string | null;
  engineId?: string | null;
  deviceProfile?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  averageRating?: number;
  ratingCount?: number;
  userRating?: number | null;
  playCount?: number;
  totalPlaytimeMs?: number;
};

interface BundledEngineGame {
  readonly kind: 'bundled';
  readonly id: string;
  readonly gameId: string;
  readonly title: string;
  readonly genre: string;
  readonly description: string;
  readonly engineId: EngineId;
  readonly primaryDevice: DeviceId;
  readonly supportedDevices: readonly DeviceId[];
  readonly releaseOrder: number;
  readonly playHref: string;
}

type UnifiedLibraryGame = PublicGame | BundledEngineGame;

const BUNDLED_ENGINE_GAMES: readonly BundledEngineGame[] = [
  {
    kind: 'bundled',
    id: 'prism-realm',
    gameId: 'e6f9b3c4-7a28-4d51-b936-8d4c2a70e507',
    title: 'Prism Realm',
    genre: 'Adventure',
    description: 'Lush 256×192 32-color crystal-kingdom action-adventure on Slopboy Fold SP spanning 3 vibrant zones, directional crystal slashes, and the Sanctum Guardian.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-fold',
    supportedDevices: getSupportedDevices('slopboy-fold'),
    releaseOrder: 6,
    playHref: '/labs/kaplay-host?cartridge=prism-realm',
  },
  {
    kind: 'bundled',
    id: 'neon-drift',
    gameId: 'd5e2a4b8-9c13-4f76-a208-7b3e6d91c405',
    title: 'Neon Drift',
    genre: 'Shooter',
    description: 'High-speed 240×160 widescreen starfighter shooter on Slopboy 2000 Wide with spread plasma, phase dash, boss dreadnoughts, and live 16-color palettes.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-wide',
    supportedDevices: getSupportedDevices('slopboy-wide'),
    releaseOrder: 5,
    playHref: '/labs/kaplay-host?cartridge=neon-drift',
  },
  {
    kind: 'bundled',
    id: 'pocket-pulse',
    gameId: 'f8a1c3d5-4e62-4b97-8c14-9e2a5f38b712',
    title: 'Pocket Pulse',
    genre: 'Arcade',
    description: 'Fast 128×128 16-color square-arena arcade action on Slopboy Pocket with Nova shockwaves, phase blink dashes, sweeping lasers, and combo orbs.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-pocket',
    supportedDevices: getSupportedDevices('slopboy-pocket'),
    releaseOrder: 7,
    playHref: '/labs/kaplay-host?cartridge=pocket-pulse',
  },
  {
    kind: 'bundled',
    id: 'crypt-blade',
    gameId: 'b4c8e1f2-3a7d-4e91-9b52-8f60a1c3d401',
    title: 'Crypt Blade',
    genre: 'Action Dungeon',
    description: '4-room dungeon adventure with directional sword slashes, invulnerable dash, locked Sanctum gate, and Crypt Warden boss battle.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-1000',
    supportedDevices: getSupportedDevices('slopboy-1000'),
    releaseOrder: 4,
    playHref: '/labs/kaplay-host?cartridge=crypt-blade',
  },
  {
    kind: 'bundled',
    id: 'sky-climber',
    gameId: 'c7f3a9d1-8e25-4b6c-8a41-5e9d2c70b603',
    title: 'Sky Climber',
    genre: 'Platformer',
    description: '3-stage scrolling platformer with double jump, air dash, moving platforms, spring pads, checkpoints, and combo coins.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-1000',
    supportedDevices: getSupportedDevices('slopboy-1000'),
    releaseOrder: 3,
    playHref: '/labs/kaplay-host?cartridge=sky-climber',
  },
  {
    kind: 'bundled',
    id: 'gem-miner',
    gameId: '39b1f7c2-9a4d-45e8-b8c1-6204d9c3a810',
    title: 'Gem Miner',
    genre: 'Arcade',
    description: 'Collect gems across procedurally shifting caverns on Slopboy 1000 with persistent high scores.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-1000',
    supportedDevices: getSupportedDevices('slopboy-1000'),
    releaseOrder: 1,
    playHref: '/labs/kaplay-host?cartridge=gem-miner',
  },
  {
    kind: 'bundled',
    id: 'star-hopper',
    gameId: '7a4e2c18-5f3b-4d90-a612-8b3d1e4f9c20',
    title: 'Star Hopper',
    genre: 'Arcade',
    description: 'Weave through drifting meteors and collect star beacons with boost and vertical hop maneuvers.',
    engineId: 'kaplay',
    primaryDevice: 'slopboy-1000',
    supportedDevices: getSupportedDevices('slopboy-1000'),
    releaseOrder: 2,
    playHref: '/labs/kaplay-host?cartridge=star-hopper',
  },
] as const;

const SORT_OPTIONS: ReadonlyArray<{ readonly value: SortOption; readonly label: string }> = [
  { value: 'featured', label: 'Featured' },
  { value: 'rating', label: 'Highest Rated' },
  { value: 'most-played', label: 'Most Played' },
  { value: 'newest', label: 'Newest' },
  { value: 'colors-desc', label: 'Hardware Tier (32C → 4C)' },
  { value: 'title-asc', label: 'Title (A → Z)' },
  { value: 'title-desc', label: 'Title (Z → A)' },
];

function parseTimestamp(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export default function V2GameLibrary({cloudBackupsEnabled}:{cloudBackupsEnabled:boolean}){
  const [games,setGames]=useState<PublicGame[]>([]),[offline,setOffline]=useState<InstalledGame[]>([]);
  const [savedIds,setSavedIds]=useState<string[]>([]),[myGames,setMyGames]=useState<CatalogRow[]|null|undefined>(undefined);
  const [offlineState,setOfflineState]=useState('Checking installed games…');
  const [saveState,setSaveState]=useState('Checking local saves…');
  const [catalogState,setCatalogState]=useState('Loading public games…'),[libraryError,setLibraryError]=useState('');
  const [cursor,setCursor]=useState<string|null>(null);
  const [history,setHistory]=useState<Record<string,GameHistory>>({});
  const [snapshots,setSnapshots]=useState<Record<string,LocalSnapshot[]>>({});
  const [openSaves,setOpenSaves]=useState<string|null>(null);
  const [pending,setPending]=useState<string|null>(null);
  const [ratingPendingId,setRatingPendingId]=useState<string|null>(null);
  const [notice,setNotice]=useState('');
  const [selectedDevice,setSelectedDevice]=useState<'all'|DeviceId>('all');
  const [selectedEngine,setSelectedEngine]=useState<'all'|EngineId>('all');
  const [selectedGenre,setSelectedGenre]=useState<string>('All');
  const [sortBy,setSortBy]=useState<SortOption>('featured');
  const [searchQuery,setSearchQuery]=useState('');
  const {theme}=useV2Theme();

  async function loadCatalog(next?:string){
    try{
      const response=await fetch('/api/games?limit=24'+(next?'&cursor='+encodeURIComponent(next):''),{cache:'no-store'});
      if(!response.ok)throw Error();
      const data=await response.json() as {games:CatalogRow[];nextCursor:string|null};
      const results=await Promise.all(data.games.map(async item=>{
        let playable=false;try{playable=(await fetch('/api/public-games/'+item.id,{cache:'no-store'})).ok;}catch{}
        const primaryDevice = normalizeDeviceId(item.deviceProfile);
        return {
          kind: 'catalog' as const,
          gameId: item.id,
          title: item.title,
          genre: item.genre,
          description: item.description ?? '',
          playable,
          engineId: normalizeEngineId(item.engineId),
          primaryDevice,
          supportedDevices: getSupportedDevices(primaryDevice),
          createdAt: item.createdAt ?? null,
          updatedAt: item.updatedAt ?? null,
          averageRating: typeof item.averageRating === 'number' && Number.isFinite(item.averageRating) ? item.averageRating : 0,
          ratingCount: typeof item.ratingCount === 'number' && Number.isFinite(item.ratingCount) ? item.ratingCount : 0,
          userRating: typeof item.userRating === 'number' && Number.isInteger(item.userRating) ? item.userRating : null,
          playCount: typeof item.playCount === 'number' && Number.isFinite(item.playCount) ? item.playCount : 0,
          totalPlaytimeMs: typeof item.totalPlaytimeMs === 'number' && Number.isFinite(item.totalPlaytimeMs) ? item.totalPlaytimeMs : 0,
        };
      }));
      setGames(previous=>next?[...previous,...results]:results);setCursor(data.nextCursor);setCatalogState('');
    }catch{setCatalogState('Public catalog is unavailable. Please try again later.');}
  }
  async function refreshLibrary(){
    try{const response=await fetch('/api/account/library',{cache:'no-store'});
      if(response.status===401){setMyGames(null);return;}
      if(!response.ok)throw Error();const data=await response.json();setMyGames(data.games);setLibraryError('');
    }catch{setLibraryError('Account library unavailable.');}
  }
  async function addGame(gameId:string){
    try{const response=await fetch('/api/account/library',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({gameId})});
      if(response.status===401){setLibraryError('Sign in to add games to your library.');return;}
      if(!response.ok)throw Error();await refreshLibrary();
    }catch{setLibraryError('Could not add game to your library.');}
  }
  async function refreshOffline(){
    try{setOffline(await listOfflineGames());setOfflineState('');}
    catch{setOfflineState('Offline installation status is unavailable.');}
  }
  useEffect(()=>{let active=true;queueMicrotask(()=>{if(!active)return;void loadCatalog();void refreshLibrary();
    listLocalSaveGameIds().then(ids=>{if(active){setSavedIds(ids);setSaveState('');}})
      .catch(()=>{if(active)setSaveState('Local save status is unavailable.');});
    listOfflineGames().then(items=>{if(active){setOffline(items);setOfflineState('');}})
      .catch(()=>{if(active)setOfflineState('Offline installation status is unavailable.');});
  });return()=>{active=false;};},[]);
  useEffect(()=>{
    const handle=requestAnimationFrame(()=>{
      const records:Record<string,GameHistory>={};
      for(const game of games)records[game.gameId]=getBrowserHistory(game.gameId);
      for(const game of BUNDLED_ENGINE_GAMES)records[game.gameId]=getBrowserHistory(game.gameId);
      setHistory(records);
    });
    return()=>cancelAnimationFrame(handle);
  },[games]);

  const allUnifiedGames = useMemo<readonly UnifiedLibraryGame[]>(() => {
    const dbIds = new Set(games.map(g => g.gameId));
    const extras = BUNDLED_ENGINE_GAMES.filter(g => !dbIds.has(g.gameId));
    return [...games, ...extras];
  }, [games]);

  const genres=useMemo(()=>{
    const unique=new Set<string>();
    for(const game of allUnifiedGames){if(game.genre)unique.add(game.genre);}
    return ['All',...Array.from(unique).sort()];
  },[allUnifiedGames]);

  const filteredGames=useMemo(()=>{
    const q=searchQuery.trim().toLowerCase();
    const list = allUnifiedGames.filter(game=>{
      if(selectedDevice!=='all'&&!game.supportedDevices.includes(selectedDevice))return false;
      if(selectedEngine!=='all'&&game.engineId!==selectedEngine)return false;
      if(selectedGenre!=='All'&&game.genre!==selectedGenre)return false;
      if(!q)return true;
      const engineLabel = getEngineMeta(game.engineId).label.toLowerCase();
      return (
        game.title.toLowerCase().includes(q) ||
        game.genre.toLowerCase().includes(q) ||
        game.description.toLowerCase().includes(q) ||
        engineLabel.includes(q)
      );
    });
    if(sortBy==='featured')return list;
    return [...list].sort((a,b)=>{
      if(sortBy==='title-asc')return a.title.localeCompare(b.title);
      if(sortBy==='title-desc')return b.title.localeCompare(a.title);
      if(sortBy==='rating'){
        const countA = a.kind === 'catalog' ? a.ratingCount : 0;
        const countB = b.kind === 'catalog' ? b.ratingCount : 0;
        const avgA = a.kind === 'catalog' ? a.averageRating : 0;
        const avgB = b.kind === 'catalog' ? b.averageRating : 0;
        const hasA = countA > 0 ? 1 : 0;
        const hasB = countB > 0 ? 1 : 0;
        return hasB - hasA || avgB - avgA || countB - countA || a.title.localeCompare(b.title);
      }
      if(sortBy==='most-played'){
        const ha=history[a.gameId];
        const hb=history[b.gameId];
        const playsA = (a.kind === 'catalog' ? a.playCount : 0) + (ha?.launches ?? 0);
        const playsB = (b.kind === 'catalog' ? b.playCount : 0) + (hb?.launches ?? 0);
        const timeA = (a.kind === 'catalog' ? a.totalPlaytimeMs : 0) + (ha?.activeMs ?? 0);
        const timeB = (b.kind === 'catalog' ? b.totalPlaytimeMs : 0) + (hb?.activeMs ?? 0);
        return playsB - playsA || timeB - timeA || a.title.localeCompare(b.title);
      }
      if(sortBy==='newest'){
        const ta = a.kind === 'catalog'
          ? Math.max(parseTimestamp(a.updatedAt), parseTimestamp(a.createdAt))
          : a.releaseOrder;
        const tb = b.kind === 'catalog'
          ? Math.max(parseTimestamp(b.updatedAt), parseTimestamp(b.createdAt))
          : b.releaseOrder;
        return tb - ta || b.gameId.localeCompare(a.gameId);
      }
      if(sortBy==='colors-desc'){
        return (
          getPrimaryDeviceColorCount(b.primaryDevice) - getPrimaryDeviceColorCount(a.primaryDevice) ||
          getPrimaryDevicePixels(b.primaryDevice) - getPrimaryDevicePixels(a.primaryDevice) ||
          a.title.localeCompare(b.title)
        );
      }
      return 0;
    });
  },[allUnifiedGames,selectedDevice,selectedEngine,selectedGenre,searchQuery,sortBy,history]);

  const hasActiveFilters =
    selectedDevice !== 'all' ||
    selectedEngine !== 'all' ||
    selectedGenre !== 'All' ||
    searchQuery.trim() !== '' ||
    sortBy !== 'featured';
  const activeSortLabel = SORT_OPTIONS.find(opt => opt.value === sortBy)?.label ?? 'Featured';

  function resetFilters() {
    setSelectedDevice('all');
    setSelectedEngine('all');
    setSelectedGenre('All');
    setSortBy('featured');
    setSearchQuery('');
  }

  async function handleRateGame(game: PublicGame, star: number) {
    if (ratingPendingId === game.gameId) return;
    setRatingPendingId(game.gameId);
    setNotice('');
    const clearing = game.userRating === star;
    const outcome = clearing
      ? await clearGameRating(game.gameId)
      : await submitGameRating(game.gameId, star);
    setRatingPendingId(null);
    if (!outcome.ok) {
      setNotice(outcome.message);
      return;
    }
    const { summary } = outcome;
    setGames(prev =>
      prev.map(item =>
        item.gameId === game.gameId
          ? {
              ...item,
              averageRating: summary.averageRating,
              ratingCount: summary.ratingCount,
              userRating: summary.userRating,
              playCount: summary.playCount ?? item.playCount,
              totalPlaytimeMs: summary.totalPlaytimeMs ?? item.totalPlaytimeMs,
            }
          : item,
      ),
    );
    setNotice(
      clearing
        ? `Removed your rating for ${game.title}.`
        : `Saved your ${star}★ rating for ${game.title}.`,
    );
  }

  function renderDeviceBadges(primaryDevice: DeviceId, supportedDevices: readonly DeviceId[]) {
    return (
      <div className="v2-device-badges" aria-label="Compatible Slopboy devices">
        {supportedDevices.map(deviceId => {
          const meta = getDeviceMeta(deviceId);
          const isNative = deviceId === primaryDevice;
          return (
            <span
              key={deviceId}
              className={`v2-device-badge${isNative ? ' is-native' : ''}`}
              title={isNative ? `Native on ${meta.name} (${meta.resolution} · ${meta.colors}C)` : `Compatible with ${meta.name}`}
            >
              {meta.shortLabel}
            </span>
          );
        })}
      </div>
    );
  }

  function renderRatingRow(game: PublicGame) {
    const activeStars = game.userRating ?? (game.ratingCount > 0 ? Math.round(game.averageRating) : 0);
    const busy = ratingPendingId === game.gameId;
    return (
      <div className="v2-rating-row" aria-label={`Rating for ${game.title}`}>
        <div className="v2-stars" role="group" aria-label={`Rate ${game.title} from 1 to 5 stars`}>
          {[1, 2, 3, 4, 5].map(star => {
            const filled = star <= activeStars;
            return (
              <button
                key={star}
                type="button"
                disabled={busy}
                className={`v2-star-btn${filled ? ' is-filled' : ''}${game.userRating === star ? ' is-selected' : ''}`}
                aria-label={
                  game.userRating === star
                    ? `Clear your ${star}-star rating for ${game.title}`
                    : `Rate ${game.title} ${star} out of 5 stars`
                }
                aria-pressed={game.userRating === star}
                onClick={() => void handleRateGame(game, star)}
              >
                ★
              </button>
            );
          })}
        </div>
        <span className="v2-rating-meta">
          {game.ratingCount > 0 ? (
            <>
              <strong>{game.averageRating.toFixed(1)}</strong> ({game.ratingCount})
              {game.userRating ? ` · You: ${game.userRating}★` : ''}
            </>
          ) : (
            'No ratings yet'
          )}
        </span>
      </div>
    );
  }

  async function expandSaves(gameId:string){
    if(openSaves===gameId){setOpenSaves(null);return;}
    setOpenSaves(gameId);setNotice('');
    try{
      const available=await listLocalSnapshots(gameId);
      setSnapshots(prev=>({...prev,[gameId]:available}));
    }catch{setNotice('Local saves are unavailable in this browser.');}
  }
  async function withSlots(gameId:string,op:()=>Promise<unknown>,success:string){
    setPending(gameId);setNotice('');
    try{
      await op();
      const refreshed=await listLocalSnapshots(gameId);
      setSnapshots(prev=>({...prev,[gameId]:refreshed}));
      setNotice(success);
    }catch(error){setNotice(error instanceof Error?error.message:'Unable to access local saves.');}
    finally{setPending(null);}
  }

  return <main className="v2-library" data-v2-theme={theme}>
    <div className="v2-library-inner">
      <div className="v2-library-intro">
        <div>
          <p className="v2-library-eyebrow">YOUR CARTRIDGE SHELF / MULTI-GEN COLLECTION</p>
          <h1>Pick a world.<br/><em>Insert a cartridge.</em></h1>
          <p>Browse every Slopboy cartridge in one unified shelf. Filter by handheld generation, engine, or genre, rate your favorites, and play in 2D, 2.5D, or full 3D.</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <V2ActionLink href="/ai" variant="primary" size="sm">
              <span className="inline-flex items-center gap-1.5">
                <SparklesIcon /> Build your own with AI
              </span>
            </V2ActionLink>
            <V2ActionLink href="/dashboard" variant="secondary" size="sm">
              <span className="inline-flex items-center gap-1.5">
                <CartridgeIcon /> Creator Studio
              </span>
            </V2ActionLink>
          </div>
        </div>
        <Card className="v2-cloud-state">
          <Card.Content className="v2-cloud-state-body">
            <div className="v2-cloud-state-head">
              <strong className="inline-flex items-center gap-1.5">
                <ShieldCheckIcon className="text-accent" /> Cloud saves
              </strong>
              <Chip variant="secondary" color={cloudBackupsEnabled?'accent':'default'}>
                {cloudBackupsEnabled?'Manual backups':'Not connected'}
              </Chip>
            </div>
            {cloudBackupsEnabled ? <>
              <p>Legacy backup tools cover the original autosave slot. Manage named saves and cloud sync inside the game player.</p>
              <small>10 MiB per account</small>
            </> : <p>Local saves stay on this device and work offline anytime.</p>}
          </Card.Content>
        </Card>
      </div>

      {notice&&<Alert status="default" className="v2-library-notice-alert">
        <Alert.Indicator/>
        <Alert.Content>
          <Alert.Description><span role="status">{notice}</span></Alert.Description>
        </Alert.Content>
      </Alert>}

      <section aria-label="Library filters and sorting" className="v2-library-controls">
        <div className="v2-filter-row">
          <span className="v2-filter-label">DEVICE</span>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter games by compatible device">
            <Button
              size="sm"
              variant={selectedDevice === 'all' ? 'primary' : 'secondary'}
              onPress={() => setSelectedDevice('all')}
            >
              All Devices
            </Button>
            {DEVICE_CATALOG.map(device => (
              <Button
                key={device.id}
                size="sm"
                variant={selectedDevice === device.id ? 'primary' : 'secondary'}
                onPress={() => setSelectedDevice(device.id)}
              >
                {device.name}
              </Button>
            ))}
          </div>
        </div>

        <div className="v2-filter-row v2-filter-row--split">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter games by engine">
            <span className="v2-filter-label">ENGINE</span>
            <Button
              size="sm"
              variant={selectedEngine === 'all' ? 'primary' : 'secondary'}
              onPress={() => setSelectedEngine('all')}
            >
              All Engines
            </Button>
            {ENGINE_CATALOG.map(engine => (
              <Button
                key={engine.id}
                size="sm"
                variant={selectedEngine === engine.id ? 'primary' : 'secondary'}
                onPress={() => setSelectedEngine(engine.id)}
              >
                {engine.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="v2-filter-row v2-filter-row--split">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter cartridges by genre">
            <span className="v2-filter-label">GENRE</span>
            {genres.map(genre=>(
              <Button
                key={genre}
                size="sm"
                variant={selectedGenre===genre?'primary':'secondary'}
                onPress={()=>setSelectedGenre(genre)}
              >
                {genre}
              </Button>
            ))}
          </div>

          <div className="v2-controls-right">
            <label className="v2-sort-wrap">
              <span className="v2-filter-label">SORT</span>
              <select
                aria-label="Sort games"
                className="v2-sort-select"
                value={sortBy}
                onChange={e => setSortBy(e.target.value as SortOption)}
              >
                {SORT_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>
            <div className="v2-search-wrap">
              <TextField aria-label="Search cartridges">
                <Input
                  value={searchQuery}
                  onChange={e=>setSearchQuery(e.target.value)}
                  placeholder="Search cartridges…"
                />
              </TextField>
            </div>
            {hasActiveFilters && (
              <Button size="sm" variant="tertiary" onPress={resetFilters}>
                Reset
              </Button>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="shelf-heading" className="v2-shelf">
        <div className="v2-shelf-heading">
          <h2 id="shelf-heading" className="inline-flex items-center gap-2">
            <GamepadIcon className="text-accent" />
            Available cartridges <span>{filteredGames.length} {filteredGames.length===1?'game':'games'}</span>
            {sortBy !== 'featured' && <em className="v2-sort-badge">Sorted: {activeSortLabel}</em>}
          </h2>
          <span>Click any cartridge to insert &amp; play</span>
        </div>

        {catalogState&&<div className="v2-library-state-row" role="status">
          {catalogState.startsWith('Loading')&&<Spinner size="sm"/>}
          <span>{catalogState}</span>
        </div>}
        {!catalogState&&allUnifiedGames.length===0&&<p className="v2-library-muted">No public games are available yet.</p>}
        {!catalogState&&allUnifiedGames.length>0&&filteredGames.length===0&&(
          <div className="rounded-[var(--radius)] border border-border bg-[var(--surface-secondary)] p-6 text-center flex flex-col items-center gap-2">
            <p className="text-sm text-muted">No cartridges match your current filter.</p>
            <Button size="sm" variant="secondary" onPress={resetFilters}>
              Clear filters
            </Button>
          </div>
        )}
        <div className="v2-cart-grid">{filteredGames.map((game,index)=>{
          const record=history[game.gameId];
          const active=Boolean(record&&record.launches>0);
          const primaryMeta = getDeviceMeta(game.primaryDevice);
          const engineMeta = getEngineMeta(game.engineId);

          if (game.kind === 'bundled') {
            return (
              <article key={game.gameId} className="v2-library-card v2-bundled-game" data-engine={game.engineId}>
                <Link className="v2-cartridge-link" href={game.playHref} aria-label={`Insert ${game.title} cartridge`}>
                  <V2CartridgeArt
                    id={game.gameId}
                    title={game.title}
                    genre={game.genre}
                    deviceLabel={`${primaryMeta.shortLabel} · ${primaryMeta.colors}C`}
                    index={index}
                  />
                </Link>
                <div className="v2-library-card-details">
                  <div className="v2-library-title">
                    <h3>{game.title}</h3>
                    <div className="v2-title-chips">
                      {engineMeta.showCardTag && (
                        <span className="v2-engine-tag" data-testid={`engine-tag-${game.engineId}`}>
                          {engineMeta.label}
                        </span>
                      )}
                      <Chip variant="secondary">{game.genre}</Chip>
                    </div>
                  </div>
                  {renderDeviceBadges(game.primaryDevice, game.supportedDevices)}
                  <p>{game.description}</p>
                  <div className="v2-library-history">
                    <div><span>Display</span><strong>{primaryMeta.resolution} · {primaryMeta.colors}C</strong></div>
                    <div><span>Your play</span><strong>{active&&record?formatActiveTime(record.activeMs):'Not yet'}</strong></div>
                    <div><span>Last played</span><strong>{active&&record?.lastPlayedAt?new Date(record.lastPlayedAt).toLocaleDateString():'Never'}</strong></div>
                  </div>
                  <div className="v2-library-actions">
                    <V2ActionLink className="v2-library-play" variant="primary" size="sm" href={game.playHref}>
                      <span className="inline-flex items-center gap-1.5"><PlayIcon /> Insert &amp; play</span>
                    </V2ActionLink>
                  </div>
                </div>
              </article>
            );
          }

          return <article key={game.gameId} className="v2-library-card v2-library-game" data-engine={game.engineId}>
            <Link className="v2-cartridge-link" href={(game.playable?'/play/':'/games/')+game.gameId} aria-label={(game.playable?'Insert ':'View ')+game.title+' cartridge'}>
              <V2CartridgeArt
                id={game.gameId}
                title={game.title}
                genre={game.genre}
                deviceLabel={`${primaryMeta.shortLabel} · ${primaryMeta.colors}C`}
                index={index}
              />
            </Link>
            <div className="v2-library-card-details">
              <div className="v2-library-title">
                <h3>{game.title}</h3>
                <div className="v2-title-chips">
                  {engineMeta.showCardTag && (
                    <span className="v2-engine-tag" data-testid={`engine-tag-${game.engineId}`}>
                      {engineMeta.label}
                    </span>
                  )}
                  <Chip variant="secondary">{game.genre}</Chip>
                </div>
              </div>
              {renderDeviceBadges(game.primaryDevice, game.supportedDevices)}
              {renderRatingRow(game)}
              <p>{game.description}</p>
              <div className="v2-library-history">
                <div><span>Global plays</span><strong>{game.playCount > 0 ? game.playCount.toLocaleString() : '0'}</strong></div>
                <div><span>Your play</span><strong>{active&&record?formatActiveTime(record.activeMs):'Not yet'}</strong></div>
                <div><span>Last played</span><strong>{active&&record?.lastPlayedAt?new Date(record.lastPlayedAt).toLocaleDateString():'Never'}</strong></div>
              </div>
              <div className="v2-library-actions">
                {game.playable?<>
                  <V2ActionLink className="v2-library-play" variant="primary" size="sm" href={'/play/'+game.gameId}>
                    <span className="inline-flex items-center gap-1.5"><PlayIcon /> Insert &amp; play</span>
                  </V2ActionLink>
                  <OfflineInstallControl gameId={game.gameId} onChanged={()=>void refreshOffline()}/>
                </>:<V2ActionLink variant="secondary" size="sm" href={'/games/'+game.gameId}>Game details</V2ActionLink>}
                <Button size="sm" variant="secondary" onPress={()=>void addGame(game.gameId)}>Add to My Library</Button>
                <Button className="sb-control" size="sm" variant="secondary" onPress={()=>void expandSaves(game.gameId)}
                  aria-expanded={openSaves===game.gameId} aria-controls={'v2-save-'+game.gameId}>Local saves</Button>
              </div>
              {openSaves===game.gameId&&<div id={'v2-save-'+game.gameId} className="v2-local-saves">
                <div className="v2-local-save-head"><strong>Offline backup slots</strong><span>{snapshots[game.gameId]?.length??0} / {LOCAL_SNAPSHOT_SLOTS}</span></div>
                <p>Legacy IndexedDB snapshots of the original autosave. Manage named saves inside the game player. Clearing browser storage may erase local saves.</p>
                {cloudBackupsEnabled && game.playable && <CloudGameBackups gameId={game.gameId}/>}
                <Button className="sb-control sb-control-primary" size="sm" variant="primary" isDisabled={pending===game.gameId}
                  onPress={()=>void withSlots(game.gameId,()=>saveLocalSnapshot(game.gameId),'Local snapshot saved.')}>
                  Back up current save
                </Button>
                {(snapshots[game.gameId]??[]).map(slot=><div className="v2-local-slot" key={slot.slot}>
                  <div><strong>Slot {slot.slot}</strong><small>{new Date(slot.createdAt).toLocaleString()} · {slot.bytes} bytes</small></div>
                  <Button size="sm" variant="secondary" isDisabled={pending===game.gameId}
                    onPress={()=>{if(window.confirm('Replace the current autosave with this local snapshot?'))
                      void withSlots(game.gameId,()=>restoreLocalSnapshot(game.gameId,slot.slot),'Autosave restored. Launch the game to load it.');}}>
                    Restore
                  </Button>
                  <Button className="sb-control" size="sm" variant="tertiary" isDisabled={pending===game.gameId}
                    onPress={()=>{if(window.confirm('Delete this local backup?'))
                      void withSlots(game.gameId,()=>deleteLocalSnapshot(game.gameId,slot.slot),'Local backup deleted.');}}>
                    Delete
                  </Button>
                </div>)}
              </div>}
            </div>
          </article>;
        })}</div>
        {cursor&&<div className="v2-library-more"><Button variant="secondary" onPress={()=>void loadCatalog(cursor)}>Load more</Button></div>}
      </section>

      <div className="v2-library-secondary-grid">
        <section aria-labelledby="account-library" className="v2-library-sub">
          <div className="v2-shelf-heading"><h2 id="account-library">My Library</h2><span>Account collection</span></div>
          {libraryError&&<p role="status" className="v2-library-muted">{libraryError}</p>}
          {myGames===undefined?(!libraryError&&<div className="v2-library-state-row"><Spinner size="sm"/><span>Loading your account library…</span></div>):
            myGames===null?<p className="v2-library-muted"><V2TextLink href="/auth/sign-in">Sign in</V2TextLink> to view your account library.</p>:
            myGames.length===0?<p className="v2-library-muted">Your library is empty. Add any cartridge above to bookmark it here.</p>:
            <ul className="v2-library-list">{myGames.map(game=><li key={game.id}>
              <V2TextLink href={'/games/'+game.id}>{game.title}</V2TextLink>
              <Chip variant="secondary">{game.genre}</Chip>
            </li>)}</ul>}
        </section>

        <section aria-labelledby="device-library" className="v2-library-sub">
          <div className="v2-shelf-heading"><h2 id="device-library">Installed on this device</h2><span>Offline cache</span></div>
          {offlineState&&<p role="status" className="v2-library-muted">{offlineState}</p>}
          {!offlineState&&offline.length===0&&<p className="v2-library-muted">No games are installed for offline play yet.</p>}
          {offline.length>0&&<ul className="v2-library-list">{offline.map(item=><li key={item.gameId}>
            <a href={'/play/'+item.gameId} className="v2-installed-link" data-testid={'installed-link-'+item.gameId}>{item.title}</a>
            <LocalGameSaves gameId={item.gameId} showInstall={!games.some(game=>game.gameId===item.gameId&&game.playable)} onInstallChanged={()=>void refreshOffline()}/>
          </li>)}</ul>}
          {saveState&&<p role="status" className="v2-library-muted">{saveState}</p>}
          {savedIds.filter(id=>!offline.some(item=>item.gameId===id)&&!games.some(game=>game.gameId===id)).map(id=><div key={id} className="v2-orphan-save">
            <span>Local save · <code>{id}</code></span>
            <LocalGameSaves gameId={id} onInstallChanged={()=>void refreshOffline()}/>
          </div>)}
        </section>
      </div>
    </div>
  </main>;
}
