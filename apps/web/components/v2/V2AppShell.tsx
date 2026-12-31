'use client';

import {Suspense,createContext,useCallback,useContext,useEffect,useMemo,useState,type ReactNode} from 'react';
import Link from 'next/link';
import {V2ActionLink,V2TextLink} from './V2RouteControls';
import V2NavigationProgress from './V2NavigationProgress';
import {usePathname} from 'next/navigation';
import {Button} from '@heroui/react';
import './v2-shell.css';

export type V2Theme='dark'|'light';
export const V2_THEME_STORAGE_KEY='slopboy:v2:theme';
interface V2ThemeState {readonly theme:V2Theme; readonly toggleTheme:()=>void}
const ThemeContext=createContext<V2ThemeState|null>(null);

export function useV2Theme():V2ThemeState {
  const value=useContext(ThemeContext);
  if(!value)throw Error('V2 theme must be used inside the shared V2 app shell');
  return value;
}

function SunIcon(){
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4"/>
      <path d="M12 2v2"/><path d="M12 20v2"/>
      <path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/>
      <path d="M2 12h2"/><path d="M20 12h2"/>
      <path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>
    </svg>
  );
}

function MoonIcon(){
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>
    </svg>
  );
}

/** One header/footer/theme owner for canonical routes; legacy pages are separate. */
export default function V2AppShell({children}:{children:ReactNode}){
  const pathname=usePathname();
  const sharedHeroUI=pathname!=='/labs/design-system';
  const [theme,setTheme]=useState<V2Theme>('dark');
  const [themeReady,setThemeReady]=useState(false);
  useEffect(()=>{
    let innerFrame:number|null=null;
    const frame=requestAnimationFrame(()=>{
      try{
        if(window.localStorage.getItem(V2_THEME_STORAGE_KEY)==='light')setTheme('light');
      }catch{/* Preferences must never block a game. */}
      innerFrame=requestAnimationFrame(()=>setThemeReady(true));
    });
    return()=>{
      cancelAnimationFrame(frame);
      if(innerFrame!==null)cancelAnimationFrame(innerFrame);
    };
  },[]);
  const toggleTheme=useCallback(()=>{
    const next=theme==='dark'?'light':'dark';
    setTheme(next);
    try{window.localStorage.setItem(V2_THEME_STORAGE_KEY,next);}catch{/* Optional guest preference. */}
  },[theme]);
  const state=useMemo(()=>({theme,toggleTheme}),[theme,toggleTheme]);
  const onDevices=pathname==='/'||pathname==='/devices';
  const onLibrary=pathname==='/library'||pathname.startsWith('/play/')||pathname.startsWith('/games/');
  const onAccount=pathname==='/dashboard'||pathname.startsWith('/auth/')||pathname.startsWith('/manage/');

  return <ThemeContext.Provider value={state}>
    <div className={`sb-v2-shell ${theme}${sharedHeroUI?' sb-heroui-live':''}`} data-v2-theme={theme} data-theme={theme} data-theme-ready={themeReady?'true':undefined}>
      <Suspense fallback={null}>
        <V2NavigationProgress />
      </Suspense>
      <header className="sb-v2-header">
        <div className="sb-v2-header-inner">
          <Link className="sb-v2-brand" href="/" aria-label="Slopboy home">
            SLOPBOY
          </Link>
          <span className="sb-v2-header-descriptor">IMAGINARY HANDHELDS · REAL TINY GAMES</span>
          <nav className="sb-v2-nav" aria-label="Slopboy navigation">
            <V2ActionLink href="/devices" size="sm" variant={onDevices?'secondary':'ghost'}
              ariaCurrent={onDevices?'page':undefined}>Devices</V2ActionLink>
            <V2ActionLink href="/library" size="sm" variant={onLibrary?'secondary':'ghost'}
              ariaCurrent={onLibrary?'page':undefined}>Library</V2ActionLink>
            <V2ActionLink href="/dashboard" size="sm"
              variant={onAccount?'secondary':'ghost'}
              ariaCurrent={onAccount?'page':undefined}>
              Account
            </V2ActionLink>
            <Button size="sm" variant="secondary" className="sb-control sb-v2-theme-toggle"
              onPress={toggleTheme} aria-label={theme==='dark'?'Switch to light theme':'Switch to dark theme'}>
              <span aria-hidden="true">{theme==='dark'?<SunIcon/>:<MoonIcon/>}</span>
              <span>{theme==='dark'?'Light':'Dark'}</span>
            </Button>
          </nav>
        </div>
      </header>
      <div className="sb-v2-main">{children}</div>
      <footer className="sb-v2-footer">
        <div className="sb-v2-footer-inner">
          <Link href="/" className="sb-v2-footer-brand">SLOPBOY</Link>
          <span>Imaginary handhelds, real tiny games.</span>
          <nav aria-label="Footer navigation">
            <V2TextLink href="/library">Library</V2TextLink>
            <V2TextLink href="/labs/kaplay">Engine lab</V2TextLink>
            <V2TextLink href="/legacy">Legacy prototype</V2TextLink>
          </nav>
        </div>
      </footer>
    </div>
  </ThemeContext.Provider>;
}
