import {V2ActionLink} from '../../components/v2/V2RouteControls';
import {V2_DEVICE_1000,V2_DEVICE_FAMILIES} from '@slopboy/hardware/v2';
import '../v2/v2-hub.css';

export default function V2LabHome(){
  return <main className="v2-hub">
    <section className="v2-hub-hero">
      <div className="v2-hub-copy">
        <p className="v2-hub-kicker">SMALL DEVICES · INFINITE WORLDS</p>
        <h1>A pocket full<br/>of <em>possibility.</em></h1>
        <p>We are rebuilding Slopboy with original collectible handhelds, visual display limits, and a game-making platform for humans and AI.</p>
        <div className="v2-hub-cta-row">
          <V2ActionLink className="v2-hub-cta" variant="primary" size="lg" href="/library">Open my game library <span aria-hidden="true">↗</span></V2ActionLink>
          <V2ActionLink variant="secondary" size="lg" href="/ai">Make a game with AI <span aria-hidden="true">↗</span></V2ActionLink>
        </div>
        <div className="v2-hub-status"><span className="v2-dot"/> PLAY AS A GUEST · NO ACCOUNT REQUIRED</div>
      </div>
      <div className="v2-hub-product" aria-label="Original slab-shaped handheld concept">
        <span className="v2-product-caption">CONCEPT 001 / VERTICAL SLAB</span>
        <div className="v2-hub-device">
          <div className="v2-hub-brand">SLOPBOY <small>1000</small><i/></div>
          <div className="v2-hub-bezel"><div className="v2-hub-lcd"><b>HELLO<br/>FUTURE_</b>
            <span className="v2-hub-sun"/><span className="v2-hub-hill"/></div><div className="v2-hub-label">INDEXED · 4 SHADES</div></div>
          <div className="v2-hub-buttons"><div className="v2-hub-cross"><i/><i/></div><div className="v2-hub-faces"><i/><i/></div></div>
          <div className="v2-hub-micro"><span>SELECT　 START</span><span>▥ ▥ ▥ ▥</span></div>
        </div>
        <span className="v2-product-foot">NOT EMULATION. A NEW LITTLE UNIVERSE.</span>
      </div>
    </section>
    <section className="v2-hub-library">
      <div className="v2-hub-section-inner">
        <p className="v2-hub-kicker">DISCOVER GAMES</p>
        <h2>Find your next world.</h2>
        <V2ActionLink variant="secondary" href="/library">Browse the library <span aria-hidden="true">↗</span></V2ActionLink>
      </div>
    </section>
    <section className="v2-hub-concepts">
      <div>
        <p className="v2-hub-kicker">ENGINE FEASIBILITY / REAL WEBGL</p>
        <h2>Try a KAPLAY cartridge</h2>
        <p>A separate test game with four-color WebGL capture, an opaque sandbox and instrumentation. Not a public cartridge uploader.</p>
        <div className="v2-hub-section-action">
          <V2ActionLink variant="secondary" size="sm" href="/labs/kaplay">
            Open KAPLAY spike <span aria-hidden="true">↗</span>
          </V2ActionLink>
        </div>
      </div>
    </section>
    <section className="v2-hub-concepts">
      <div>
        <p className="v2-hub-kicker">GEN 01 · SLOPBOY 1000 CONTRACT</p>
        <h2>{V2_DEVICE_1000.display.width} × {V2_DEVICE_1000.display.height}</h2>
        <p>Each handheld generation targets a versioned fantasy display. Slopboy 1000 starts at 4 indexed shades; future generations will expand resolution and color depth. Inputs describe device controls, not CPU or RAM caps.</p>
        <div className="v2-hub-section-action">
          <V2ActionLink variant="secondary" size="sm" href="/devices">
            View devices locker <span aria-hidden="true">↗</span>
          </V2ActionLink>
        </div>
      </div>
      <div className="v2-family-list">{V2_DEVICE_FAMILIES.map(family=><div key={family.id}><span>{family.name}</span><small>{family.status==='active'?'Playable profile':'Concept only'}</small></div>)}</div>
    </section>
  </main>;
}
