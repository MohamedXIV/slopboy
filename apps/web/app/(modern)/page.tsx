import {Card,Chip} from '@heroui/react';
import {V2ActionLink} from '../../components/v2/V2RouteControls';
import {V2_DEVICE_1000,V2_DEVICE_FAMILIES} from '@slopboy/hardware/v2';
import '../v2/v2-hub.css';

const LIBRARY_HIGHLIGHTS = [
  {label:'GUEST READY',title:'Zero friction',detail:'Play immediately on this device without creating an account.'},
  {label:'SAVE SLOTS',title:'Rolling + manual',detail:'Five automatic checkpoints plus named backups and cloud sync.'},
  {label:'OFFLINE PWA',title:'Pocket anywhere',detail:'Install curated cartridges locally and keep playing offline.'},
] as const;

const PALETTE_SWATCHES = ['#29483e','#496f45','#8eb86d','#d1e99d'] as const;

export default function V2LabHome(){
  return (
    <main className="v2-hub">
      <section className="v2-hub-hero">
        <div className="v2-hub-copy">
          <div className="v2-hub-kicker-row">
            <Chip color="accent" variant="soft">SLOPBOY · 2.0</Chip>
            <p className="v2-hub-kicker">SMALL DEVICES · INFINITE WORLDS</p>
          </div>
          <h1>A pocket full<br/>of <em>possibility.</em></h1>
          <p className="v2-hub-lead">
            We are building Slopboy with original collectible handhelds, crisp indexed-color display limits, and a game-making studio for humans and AI.
          </p>
          <div className="v2-hub-cta-row">
            <V2ActionLink className="v2-hub-cta" variant="primary" size="lg" href="/library">
              Open my game library <span aria-hidden="true">↗</span>
            </V2ActionLink>
            <V2ActionLink className="v2-hub-cta-secondary" variant="secondary" size="lg" href="/ai">
              Make a game with AI <span aria-hidden="true">↗</span>
            </V2ActionLink>
          </div>
          <div className="v2-hub-status">
            <span className="v2-dot" aria-hidden="true"/>
            <span>PLAY AS A GUEST · NO ACCOUNT REQUIRED · LOCAL SAVES INCLUDED</span>
          </div>
        </div>

        <div className="v2-hub-product-wrap">
          <div className="v2-hub-ribbon" aria-hidden="true">
            <span>● SYS.LINK // SLOPBOY-1000</span>
            <span>PWR · READY</span>
          </div>
          <div className="v2-hub-product" aria-label="Original slab-shaped handheld concept">
            <span className="v2-product-caption">CONCEPT 001 / VERTICAL SLAB</span>
            <div className="v2-hub-device">
              <div className="v2-hub-brand">SLOPBOY <small>1000</small><i/></div>
              <div className="v2-hub-bezel">
                <div className="v2-hub-lcd">
                  <b>HELLO<br/>FUTURE_</b>
                  <span className="v2-hub-sun"/>
                  <span className="v2-hub-hill"/>
                </div>
                <div className="v2-hub-label">INDEXED · 4 SHADES</div>
              </div>
              <div className="v2-hub-buttons">
                <div className="v2-hub-cross"><i/><i/></div>
                <div className="v2-hub-faces"><i/><i/></div>
              </div>
              <div className="v2-hub-micro"><span>SELECT　 START</span><span>▥ ▥ ▥ ▥</span></div>
            </div>
            <span className="v2-product-foot">NOT EMULATION. A NEW LITTLE UNIVERSE.</span>
          </div>
        </div>
      </section>

      <section className="v2-hub-library">
        <div className="v2-hub-band-inner">
          <Card className="v2-hub-panel">
            <Card.Content className="v2-hub-panel-body">
              <div className="v2-hub-hardware-bar" aria-hidden="true">
                <span className="v2-hub-vents"><i/><i/><i/><i/> CART/SLOT</span>
                <span className="v2-hub-pill-tag">● &nbsp; LIBRARY · ONLINE</span>
              </div>
              <div className="v2-hub-library-grid">
                <div className="v2-hub-library-copy">
                  <p className="v2-hub-kicker">DISCOVER GAMES</p>
                  <h2>Find your next world.</h2>
                  <p>
                    Jump into curated pocket cartridges right in your browser with tactile handheld controls, screen shaders, and instant save slots.
                  </p>
                  <div className="v2-hub-panel-actions">
                    <V2ActionLink variant="secondary" size="md" href="/library">
                      Browse the library <span aria-hidden="true">↗</span>
                    </V2ActionLink>
                  </div>
                </div>
                <div className="v2-hub-highlights">
                  {LIBRARY_HIGHLIGHTS.map(item=>(
                    <div key={item.label} className="v2-hub-highlight-tile">
                      <span>{item.label}</span>
                      <strong>{item.title}</strong>
                      <p>{item.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            </Card.Content>
          </Card>
        </div>
      </section>

      <section className="v2-hub-concepts">
        <Card className="v2-hub-panel">
          <Card.Content className="v2-hub-panel-body">
            <div className="v2-hub-hardware-bar">
              <span className="v2-hub-pill-tag">● ENGINE LAB // WEBGL</span>
              <Chip color="accent" variant="soft">KAPLAY Spike</Chip>
            </div>
            <p className="v2-hub-kicker">ENGINE FEASIBILITY / REAL WEBGL</p>
            <h2>Try a KAPLAY cartridge</h2>
            <p className="v2-hub-card-copy">
              A separate test game with four-color WebGL capture, an opaque sandbox, and live instrumentation — validating how modern engines map cleanly onto Slopboy displays.
            </p>
            <div className="v2-hub-swatches" aria-label="Four-shade indexed display palette">
              {PALETTE_SWATCHES.map(hex=>(
                <span key={hex} className="v2-hub-swatch" style={{backgroundColor:hex}} title={hex}/>
              ))}
              <small>4-SHADE INDEXED CAPTURE</small>
            </div>
            <div className="v2-hub-panel-actions">
              <V2ActionLink variant="secondary" size="sm" href="/labs/kaplay">
                Open KAPLAY spike <span aria-hidden="true">↗</span>
              </V2ActionLink>
            </div>
          </Card.Content>
        </Card>

        <Card className="v2-hub-panel">
          <Card.Content className="v2-hub-panel-body">
            <div className="v2-hub-hardware-bar">
              <span className="v2-hub-pill-tag">● SPEC // DISPLAY CONTRACT</span>
              <Chip color="success" variant="soft">Active Profile</Chip>
            </div>
            <p className="v2-hub-kicker">HARDWARE IS A CONTRACT</p>
            <h2>{V2_DEVICE_1000.display.width} × {V2_DEVICE_1000.display.height}</h2>
            <p className="v2-hub-card-copy">
              Each game targets a versioned fantasy display. Cosmetics change appearance; resolution and indexed color count define display limits. Inputs describe controls, not artificial CPU or RAM caps.
            </p>
            <div className="v2-family-list">
              {V2_DEVICE_FAMILIES.map(family=>(
                <div key={family.id} className="v2-family-row">
                  <span>{family.name}</span>
                  <Chip color={family.status==='active'?'success':'accent'} variant={family.status==='active'?'soft':'secondary'}>
                    {family.status==='active'?'Playable profile':'Concept only'}
                  </Chip>
                </div>
              ))}
            </div>
          </Card.Content>
        </Card>
      </section>
    </main>
  );
}
