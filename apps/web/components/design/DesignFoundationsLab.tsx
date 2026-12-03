'use client';

import {useState} from 'react';
import {Button,Card,Chip} from '@heroui/react';
import {V2ActionLink} from '../v2/V2RouteControls';
import {isSaveUiMuted,playSaveUiSound,setSaveUiMuted,type SaveUiSound} from '../v2/save-ui-sfx';

const SFX_SAMPLES:ReadonlyArray<{id:SaveUiSound;label:string}>=[
  {id:'open',label:'Open'},
  {id:'tap',label:'Tap'},
  {id:'save',label:'Save'},
  {id:'load',label:'Load'},
  {id:'warn',label:'Warn'},
  {id:'delete',label:'Delete'},
  {id:'close',label:'Close'},
];

const GEOMETRY_SPEC:ReadonlyArray<{token:string;radius:string;use:string}>=[
  {token:'Badge / Micro',radius:'6px',use:'Version tags (2.0), compact technical indicators'},
  {token:'Swatch / Input box',radius:'9px – 17px',use:'Color swatches, multiline TextAreas, alerts'},
  {token:'Surface / Frame',radius:'24px',use:'Functional HeroUI Cards, handheld showcase frames'},
  {token:'Interactive Pill',radius:'9999px',use:'Buttons, V2ActionLink CTAs, Inputs, Tabs, Chips'},
];

export default function DesignFoundationsLab({theme,onAction}:{theme:'light'|'dark';onAction:(msg:string)=>void}){
  const [muted,setMuted]=useState<boolean>(()=>isSaveUiMuted());

  const toggleMute=()=>{
    const next=setSaveUiMuted(!muted);
    setMuted(next);
    onAction(next?'Procedural UI sounds muted':'Procedural UI sounds enabled');
  };

  const triggerSound=(sample:{id:SaveUiSound;label:string})=>{
    playSaveUiSound(sample.id);
    onAction('Played procedural UI cue: '+sample.label+(muted?' (currently muted)':''));
  };

  return (
    <section className={'sb-lab-foundations sb-heroui-preview '+theme} aria-label="Slopboy Design Language Foundations">
      <div className="sb-lab-foundations-head">
        <div className="sb-lab-eyebrow">SLOPBOY / DESIGN LANGUAGE CONSTITUTION</div>
        <h2>Playful yet architectural.</h2>
        <p>
          Canonical rules documented in <code>docs/design/design-language.md</code> and enforced via{' '}
          <code>slopboy-theme.css</code> &amp; <code>slopboy-components.css</code>. Border-first, shadow-free, unified across Light and Dark themes.
        </p>
      </div>

      <div className="sb-lab-foundations-grid">
        <article className="sb-lab-rule-block">
          <div className="sb-lab-rule-label">01 / TYPOGRAPHY &amp; WEIGHTS</div>
          <div className="sb-lab-type-specimen">
            <span className="sb-lab-kicker-sample">HARDWARE IS A CONTRACT · MONOSPACE 700</span>
            <p className="sb-lab-display-sample">A pocket full of <em>possibility.</em></p>
            <p className="sb-lab-h2-sample">160 × 144 · Refined 400 weight</p>
            <p className="sb-lab-body-sample">
              Display headings stay at calm <code>400</code> weight with tight tracking so the app feels composed and architectural rather than heavy. Interactive controls use <code>600</code>.
            </p>
          </div>
        </article>

        <article className="sb-lab-rule-block">
          <div className="sb-lab-rule-label">02 / GEOMETRY CONTRAST (SEMI-ROUNDED + PILL)</div>
          <div className="sb-lab-geo-list">
            {GEOMETRY_SPEC.map(item=>(
              <div key={item.token} className="sb-lab-geo-row">
                <span className="sb-lab-geo-chip" style={{borderRadius:item.radius}} aria-hidden="true"/>
                <div>
                  <strong>{item.token}</strong> <small>{item.radius}</small>
                  <p>{item.use}</p>
                </div>
              </div>
            ))}
          </div>
        </article>

        <article className="sb-lab-rule-block">
          <div className="sb-lab-rule-label">03 / OPEN EDITORIAL VS. FUNCTIONAL CARDS</div>
          <div className="sb-lab-surface-compare">
            <div className="sb-lab-editorial-demo">
              <span className="sb-lab-kicker-sample">OPEN EDITORIAL (HOME / SPECS)</span>
              <div className="sb-lab-hairline-row"><span>Vertical slab</span><small>Playable profile</small></div>
              <div className="sb-lab-hairline-row"><span>Wide slab</span><small>Concept only</small></div>
            </div>
            <Card>
              <Card.Header>
                <Card.Title>Functional Card</Card.Title>
                <Card.Description>Border-first, shadow-free, reserved for interactive units like auth, games, and saves.</Card.Description>
              </Card.Header>
            </Card>
          </div>
        </article>

        <article className="sb-lab-rule-block">
          <div className="sb-lab-rule-label">04 / LINK-BUTTON CTAS &amp; PROCEDURAL SFX</div>
          <div className="sb-lab-stack">
            <div className="sb-lab-wrap" id="design-cta-demo">
              <V2ActionLink href="#design-cta-demo" variant="primary" size="sm">Primary CTA ↗</V2ActionLink>
              <V2ActionLink href="#design-cta-demo" variant="secondary" size="sm">Secondary CTA ↗</V2ActionLink>
              <V2ActionLink href="#design-cta-demo" variant="outline" size="sm">Outline</V2ActionLink>
              <V2ActionLink href="#design-cta-demo" variant="ghost" size="sm">Ghost</V2ActionLink>
            </div>
            <div className="sb-lab-sfx-bar">
              <div className="sb-lab-wrap">
                {SFX_SAMPLES.map(sample=>(
                  <Button key={sample.id} size="sm" variant="secondary" onPress={()=>triggerSound(sample)}>
                    {sample.label}
                  </Button>
                ))}
              </div>
              <div className="sb-lab-wrap">
                <Chip color={muted?'warning':'success'} variant="soft">{muted?'SFX Muted':'SFX Active'}</Chip>
                <Button size="sm" variant="outline" onPress={toggleMute}>
                  {muted?'Unmute UI SFX':'Mute UI SFX'}
                </Button>
              </div>
            </div>
          </div>
        </article>
      </div>
    </section>
  );
}
