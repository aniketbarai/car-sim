// Replace with your real itch.io project URL once published.
const ITCH_URL = "https://your-studio.itch.io/car-sim";

export const metadata = {
  title: "Download — car-sim",
  description: "Download car-sim demo builds on itch.io.",
};

export default function DownloadPage() {
  return (
    <section className="section">
      <div className="wrap">
        <h2>Download car-sim</h2>
        <p className="lede">
          Released as free demo builds on itch.io. No account or launcher required.
        </p>

        <div className="grid grid-2">
          <div className="card dl-card">
            <div className="tag">Current build</div>
            <h3>car-sim — Demo v0.1</h3>
            <div className="dl-meta">Windows 64-bit · ~6 GB · Updated 2026-12</div>
            <div className="cta-row">
              <a className="btn btn-primary" href={ITCH_URL} target="_blank" rel="noreferrer">
                Get it on itch.io
              </a>
            </div>
            <ul className="specs">
              <li>
                <span>OS</span>
                <span>Windows 10/11 64-bit</span>
              </li>
              <li>
                <span>CPU</span>
                <span>4-core, 3.0 GHz+</span>
              </li>
              <li>
                <span>GPU</span>
                <span>GTX 1060 / RX 580 or better</span>
              </li>
              <li>
                <span>RAM</span>
                <span>12 GB</span>
              </li>
              <li>
                <span>Input</span>
                <span>Wheel / gamepad / keyboard</span>
              </li>
            </ul>
          </div>

          <div className="card dl-card">
            <div className="tag">Controls</div>
            <h3>Default mapping</h3>
            <ul className="specs">
              <li>
                <span>Steer</span>
                <span>Wheel / Arrow keys</span>
              </li>
              <li>
                <span>Throttle</span>
                <span>Right trigger / W</span>
              </li>
              <li>
                <span>Brake</span>
                <span>Left trigger / S</span>
              </li>
              <li>
                <span>Handbrake</span>
                <span>Space</span>
              </li>
              <li>
                <span>Shift up / down</span>
                <span>Shift / Ctrl (manual mode)</span>
              </li>
            </ul>
            <p className="note">
              Force-feedback wheels are supported. Tune damping and lookahead in Settings →
              FFB.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
