export default function HomePage() {
  return (
    <>
      <section className="hero">
        <div className="wrap">
          <div className="eyebrow">Unreal Engine 5 · Chaos Physics</div>
          <h1>
            Drive it like you <span className="accent">mean it.</span>
          </h1>
          <p>
            A realistic driving simulator powered by a Pacejka-based tire model running on
            Unreal&rsquo;s Chaos physics. Weight transfer, downforce, and proper drivetrains —
            not arcade hand-waving.
          </p>
          <div className="cta-row">
            <a className="btn btn-primary" href="/download">
              Download on itch.io
            </a>
            <a className="btn btn-ghost" href="/leaderboard">
              View leaderboard
            </a>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <h2>What makes it real</h2>
          <p className="lede">The simulation runs in C++ at full physics tick — no faked forces.</p>
          <div className="grid grid-3">
            <div className="card">
              <div className="tag">Tires</div>
              <h3>Pacejka Magic Formula</h3>
              <p>
                Longitudinal and lateral slip curves feed forces straight into Chaos rigid
                bodies, so grip builds and breaks the way it does on real rubber.
              </p>
            </div>
            <div className="card">
              <div className="tag">Chassis</div>
              <h3>Weight transfer</h3>
              <p>
                Acceleration, braking, and cornering shift load across the axles every frame —
                this is what makes the car feel planted or twitchy.
              </p>
            </div>
            <div className="card">
              <div className="tag">Aero</div>
              <h3>Downforce & drag</h3>
              <p>
                Speed-dependent aero and adjustable ride height change the balance lap to lap,
                rewarding setup work.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <h2>Get behind the wheel</h2>
          <p className="lede">Free demo builds on itch.io, with the full sim following.</p>
          <div className="grid grid-2">
            <div className="card">
              <h3>Download &amp; play</h3>
              <p>Grab the latest build, check system requirements, and read the controls.</p>
              <div className="cta-row">
                <a className="btn btn-primary" href="/download">
                  Go to download
                </a>
              </div>
            </div>
            <div className="card">
              <h3>Compete</h3>
              <p>Submit your best laps and climb the global leaderboard across every track.</p>
              <div className="cta-row">
                <a className="btn btn-ghost" href="/leaderboard">
                  Open leaderboard
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
