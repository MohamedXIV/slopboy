/**
 * Slopboy 2.0 hardware contract, deliberately independent of any game engine.
 * Only logical resolution and indexed color count are emulated. Other hardware
 * properties (CPU, RAM, FPS, audio, ROM, saves) are NOT simulated.
 * Public v1 compatibility hardware remains unchanged.
 */
export type V2Button = 'UP'|'DOWN'|'LEFT'|'RIGHT'|'A'|'B'|'START'|'SELECT';
export type DeviceFamily = 'vertical-slab'|'wide-slab'|'compact-slab'|'folding-slab';
export interface V2HardwareProfile {
  readonly id: string;
  readonly revision: string;
  readonly family: DeviceFamily;
  readonly display: {
    readonly width: number;
    readonly height: number;
    readonly indexedColors: number;
  };
  /** Physical controls for input mapping only, not engine or resource limits. */
  readonly inputs: readonly V2Button[];
}
export interface V2DevicePalette {
  readonly id: string;
  readonly name: string;
  readonly colors: readonly string[];
}
export interface V2DeviceShell {
  readonly id: string;
  readonly name: string;
  readonly base: string;
  readonly shadow: string;
  readonly ink: string;
  readonly button: string;
  readonly accent: string;
}
export interface V2DeviceShowcaseSpec {
  readonly id: string;
  readonly generation: string;
  readonly name: string;
  readonly family: DeviceFamily;
  readonly formFactor: string;
  readonly aspectRatio: string;
  readonly tagline: string;
  readonly description: string;
  readonly defaultPaletteId: string;
  readonly palettes: readonly V2DevicePalette[];
  readonly defaultShellId: string;
  readonly shells: readonly V2DeviceShell[];
}

const STANDARD_INPUTS = ['UP','DOWN','LEFT','RIGHT','A','B','START','SELECT'] as const;

export const V2_DEVICE_1000: Readonly<V2HardwareProfile> = Object.freeze({
  id:'slopboy-1000',
  revision:'2.0.0-preview',
  family:'vertical-slab',
  display:{width:160,height:144,indexedColors:4},
  inputs:STANDARD_INPUTS,
});

export const V2_DEVICE_POCKET: Readonly<V2HardwareProfile> = Object.freeze({
  id:'slopboy-pocket',
  revision:'2.0.0-preview',
  family:'compact-slab',
  display:{width:128,height:128,indexedColors:16},
  inputs:STANDARD_INPUTS,
});

export const V2_DEVICE_WIDE: Readonly<V2HardwareProfile> = Object.freeze({
  id:'slopboy-wide',
  revision:'2.0.0-preview',
  family:'wide-slab',
  display:{width:240,height:160,indexedColors:16},
  inputs:STANDARD_INPUTS,
});

export const V2_DEVICE_FOLD: Readonly<V2HardwareProfile> = Object.freeze({
  id:'slopboy-fold',
  revision:'2.0.0-preview',
  family:'folding-slab',
  display:{width:256,height:192,indexedColors:32},
  inputs:STANDARD_INPUTS,
});

/**
 * Canonical registry of active V2 hardware profiles.
 */
const V2_HARDWARE_PROFILES: readonly Readonly<V2HardwareProfile>[] = Object.freeze([
  V2_DEVICE_1000,
  V2_DEVICE_POCKET,
  V2_DEVICE_WIDE,
  V2_DEVICE_FOLD,
]);
export function listV2HardwareProfiles(): readonly Readonly<V2HardwareProfile>[] {
  return V2_HARDWARE_PROFILES;
}
export function getV2HardwareProfile(id: string): Readonly<V2HardwareProfile> | undefined {
  return V2_HARDWARE_PROFILES.find(profile => profile.id === id);
}

export const V2_DEVICE_FAMILIES: ReadonlyArray<{readonly id:DeviceFamily;readonly name:string;readonly status:'concept'|'active'}> = [
  {id:'vertical-slab',name:'Vertical slab',status:'active'},
  {id:'compact-slab',name:'Compact slab',status:'active'},
  {id:'wide-slab',name:'Wide slab',status:'active'},
  {id:'folding-slab',name:'Folding slab',status:'active'}
];
/**
 * All palettes map the SAME four abstract shade indexes; they never alter the
 * number of colors available to game code.
 */
export const V2_LCD_PALETTES = {
  moss:{name:'Classic Moss',colors:['#dce9b1','#9ec27d','#507d5c','#203b33']},
  pocket:{name:'Pocket Warm',colors:['#e5e0c5','#b8b292','#73705a','#2c2c23']},
  phosphor:{name:'Terminal Green',colors:['#c9f5b5','#76cf78','#2f8249','#0f2d1e']},
  paper:{name:'Ink & Paper',colors:['#f2efe4','#b6b8ae','#646c68','#1d2424']}
} as const;
export type V2PaletteId=keyof typeof V2_LCD_PALETTES;

/** Curated 16-color indexed palettes for Pocket and Wide generations. */
export const V2_PALETTES_16 = {
  arcade:{
    name:'Arcade 16',
    colors:[
      '#141020','#2b2342','#4a4068','#7b729c',
      '#c7c6d8','#f6f5f0','#d93b58','#ff7a59',
      '#ffd166','#7bd389','#29946b','#1b5954',
      '#39a7ff','#3b5bdb','#9b5de5','#f78fb3',
    ],
  },
  sunset:{
    name:'Sunset Pop',
    colors:[
      '#1c1224','#3d1e3d','#6e2c4a','#a83f52',
      '#e3635b','#ff9b6a','#ffd685','#fff3d1',
      '#284b63','#3c6e71','#68a691','#a8d5ba',
      '#5c4d7d','#8e6c88','#d499b9','#f4d1dc',
    ],
  },
  cobalt:{
    name:'Cobalt CRT',
    colors:[
      '#0b1021','#162242','#223a6b','#355c9c',
      '#5c8bd6','#9ec5fe','#e8f1ff','#ff4d6d',
      '#ff8fa3','#ffb703','#fb8500','#8ac926',
      '#2ec4b6','#00bbf9','#9b5de5','#f15bb5',
    ],
  },
} as const;
export type V2Palette16Id = keyof typeof V2_PALETTES_16;

/** Curated 32-color indexed palettes for the Folding SP generation. */
export const V2_PALETTES_32 = {
  studio:{
    name:'Studio 32',
    colors:[
      '#12141c','#242838','#3d435c','#5d6585','#8892b0','#bcc6de','#e6ecf8','#ffffff',
      '#4a1829','#852236','#c9384a','#f26363','#ff9b85','#ffd2b8','#592718','#9c4523',
      '#d9722b','#f7a83b','#ffe066','#f7f4b2','#163b2d','#246644','#429e5a','#85d66b',
      '#c8f09c','#173854','#22628c','#3b99c9','#74ccf0','#38255e','#6b3fa0','#c77dff',
    ],
  },
  dream:{
    name:'Pastel Dream 32',
    colors:[
      '#1b1726','#312a42','#4f4566','#75698f','#a398bd','#cfc7e3','#edeaf5','#ffffff',
      '#5e2138','#993855','#d45b7a','#f28ca3','#ffc2cf','#ffe5eb','#6b3b24','#a85d38',
      '#e08e55','#f7bd79','#ffe3a8','#fff5d6','#1f473e','#2f7360','#54a889','#8ed4b0',
      '#c7f0d6','#1e3e61','#336999','#5ca0d3','#99ccf0','#43326b','#7b5eb0','#c2a6f0',
    ],
  },
} as const;
export type V2Palette32Id = keyof typeof V2_PALETTES_32;

export const V2_SHELLS={
  bone:{name:'Studio Bone',base:'#d9d1bc',shadow:'#9eaa9c',ink:'#283b3e',button:'#c36b5d'},
  moss:{name:'Field Moss',base:'#6f8776',shadow:'#43584b',ink:'#172521',button:'#d28f52'},
  graphite:{name:'Lab Graphite',base:'#3b484c',shadow:'#202a2d',ink:'#dbe3dc',button:'#ba5d50'},
  amber:{name:'Signal Clay',base:'#c78c65',shadow:'#87573c',ink:'#291f1b',button:'#375856'}
} as const;
export type V2ShellId=keyof typeof V2_SHELLS;

export const V2_DEVICE_SHOWCASE: readonly V2DeviceShowcaseSpec[] = Object.freeze([
  {
    id: V2_DEVICE_1000.id,
    generation: 'GEN 01',
    name: 'Slopboy 1000',
    family: 'vertical-slab',
    formFactor: 'Vertical Brick',
    aspectRatio: '10:9',
    tagline: 'Pure 4-shade monochrome craft.',
    description:
      'The inaugural vertical handheld. Its crisp 160 × 144 dot-matrix screen and 4 indexed shades reward tight readability, bold silhouettes, and unmistakable retro charm.',
    defaultPaletteId: 'moss',
    palettes: Object.entries(V2_LCD_PALETTES).map(([id, p]) => ({ id, name: p.name, colors: p.colors })),
    defaultShellId: 'bone',
    shells: [
      { id: 'bone', name: 'Studio Bone', base: '#d9d1bc', shadow: '#a9a28d', ink: '#243538', button: '#c35b52', accent: '#607864' },
      { id: 'moss', name: 'Field Moss', base: '#6f8776', shadow: '#485d4f', ink: '#14211d', button: '#d28f52', accent: '#b7cf9c' },
      { id: 'graphite', name: 'Lab Graphite', base: '#384347', shadow: '#1e2629', ink: '#e0e6e1', button: '#cc5d50', accent: '#76cf78' },
      { id: 'amber', name: 'Signal Clay', base: '#c78c65', shadow: '#8c5a3d', ink: '#291f1b', button: '#335957', accent: '#f0d8a8' },
    ],
  },
  {
    id: V2_DEVICE_POCKET.id,
    generation: 'GEN 02',
    name: 'Slopboy Pocket',
    family: 'compact-slab',
    formFactor: 'Square Palmtop',
    aspectRatio: '1:1',
    tagline: 'Ultra-portable 16-color arcade jewel.',
    description:
      'A compact 1:1 square pocket handheld engineered for instant pick-up-and-play sessions. Steps up to 16 vibrant indexed colors inside a palm-sized 128 × 128 frame.',
    defaultPaletteId: 'arcade',
    palettes: Object.entries(V2_PALETTES_16).map(([id, p]) => ({ id, name: p.name, colors: p.colors })),
    defaultShellId: 'coral',
    shells: [
      { id: 'coral', name: 'Coral Punch', base: '#e86a58', shadow: '#b54437', ink: '#261414', button: '#ffd166', accent: '#fff0d9' },
      { id: 'matcha', name: 'Matcha Mint', base: '#8bc49e', shadow: '#5b8f6e', ink: '#172b20', button: '#e86a58', accent: '#f4f7e4' },
      { id: 'violet', name: 'Atomic Violet', base: '#7e63b8', shadow: '#513c82', ink: '#f2ecff', button: '#4ce0b3', accent: '#d9c9ff' },
      { id: 'chalk', name: 'Ceramic Chalk', base: '#ece9e1', shadow: '#bfb9ad', ink: '#1f2326', button: '#3b5bdb', accent: '#ff7a59' },
    ],
  },
  {
    id: V2_DEVICE_WIDE.id,
    generation: 'GEN 03',
    name: 'Slopboy 2000 Wide',
    family: 'wide-slab',
    formFactor: 'Landscape Widescreen',
    aspectRatio: '3:2',
    tagline: 'Widescreen 3:2 action & scrolling worlds.',
    description:
      'An ergonomic landscape handheld built for side-scrolling platformers, racers, and tactical RPGs. Delivers a generous 240 × 160 widescreen canvas with 16 indexed colors.',
    defaultPaletteId: 'cobalt',
    palettes: Object.entries(V2_PALETTES_16).map(([id, p]) => ({ id, name: p.name, colors: p.colors })),
    defaultShellId: 'cobalt',
    shells: [
      { id: 'cobalt', name: 'Indigo Cobalt', base: '#3d52a0', shadow: '#26356e', ink: '#edf1ff', button: '#ffb703', accent: '#74a9ff' },
      { id: 'glacier', name: 'Glacier Ice', base: '#b8d4e3', shadow: '#83a5b8', ink: '#182833', button: '#e63946', accent: '#ffffff' },
      { id: 'stealth', name: 'Stealth Carbon', base: '#2b2f36', shadow: '#16191f', ink: '#e5e9f0', button: '#00bbf9', accent: '#ff4d6d' },
      { id: 'tangerine', name: 'Spice Orange', base: '#e07234', shadow: '#a64d1d', ink: '#24160e', button: '#2b2f36', accent: '#ffd685' },
    ],
  },
  {
    id: V2_DEVICE_FOLD.id,
    generation: 'GEN 04',
    name: 'Slopboy Fold SP',
    family: 'folding-slab',
    formFactor: 'Hinged Clamshell',
    aspectRatio: '4:3',
    tagline: 'Flagship 32-color clamshell showcase.',
    description:
      'The hinged clamshell flagship with a recessed 4:3 backlit display and full 32-color indexed depth at 256 × 192. Built for rich pixel-art worlds, deep RPGs, and expressive lighting.',
    defaultPaletteId: 'studio',
    palettes: Object.entries(V2_PALETTES_32).map(([id, p]) => ({ id, name: p.name, colors: p.colors })),
    defaultShellId: 'platinum',
    shells: [
      { id: 'platinum', name: 'Pearl Silver', base: '#cfd5dc', shadow: '#9aa3ae', ink: '#1c232b', button: '#3b5bdb', accent: '#54a889' },
      { id: 'obsidian', name: 'Onyx Black', base: '#23262e', shadow: '#111318', ink: '#e6eaf2', button: '#c77dff', accent: '#74ccf0' },
      { id: 'crimson', name: 'Flame Red', base: '#b8323e', shadow: '#7d1e27', ink: '#fff0f2', button: '#ffe066', accent: '#ff9b85' },
      { id: 'emerald', name: 'Forest Jade', base: '#2b6653', shadow: '#194235', ink: '#e6f5ef', button: '#f7a83b', accent: '#85d66b' },
    ],
  },
]);

export function getV2DeviceShowcase(id: string): V2DeviceShowcaseSpec | undefined {
  return V2_DEVICE_SHOWCASE.find(spec => spec.id === id);
}

export function getV2DefaultPalette(deviceId: string): readonly string[] {
  const spec = getV2DeviceShowcase(deviceId);
  if (spec) {
    const match = spec.palettes.find(p => p.id === spec.defaultPaletteId) ?? spec.palettes[0];
    if (match) return match.colors;
  }
  return V2_LCD_PALETTES.moss.colors;
}

export function isV2PaletteId(value:string):value is V2PaletteId{return Object.hasOwn(V2_LCD_PALETTES,value);}
export function isV2ShellId(value:string):value is V2ShellId{return Object.hasOwn(V2_SHELLS,value);}
export function validateHardwareProfile(profile:V2HardwareProfile):void{
  const {display,inputs}=profile;
  if(!/^[a-z0-9-]+$/.test(profile.id)||!/^\d+\.\d+\.\d+(?:-[a-z0-9-]+)?$/.test(profile.revision))
    throw Error('Invalid hardware identity/version');
  if(!Number.isInteger(display.width)||!Number.isInteger(display.height)||display.width<=0||display.height<=0||
      display.width*display.height>512*512||!Number.isInteger(display.indexedColors)||
      display.indexedColors<2||display.indexedColors>256)
    throw Error('Invalid display capabilities');
  if(!inputs.length||new Set(inputs).size!==inputs.length||!inputs.every(x=>['UP','DOWN','LEFT','RIGHT','A','B','START','SELECT'].includes(x)))
    throw Error('Invalid input capabilities');
}
export function matchesCartridgeRequirements(
  hardware:V2HardwareProfile,
  required:Readonly<{display:{width:number;height:number;indexedColors:number}}>
):boolean{
  return required.display.width===hardware.display.width &&
    required.display.height===hardware.display.height &&
    required.display.indexedColors<=hardware.display.indexedColors;
}
