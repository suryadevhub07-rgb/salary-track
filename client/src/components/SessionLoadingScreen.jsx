export default function SessionLoadingScreen({ exiting = false }) {
  return (
    <div
      className={`session-loading-screen${exiting ? ' is-exiting' : ''}`}
      role="status"
      aria-label="Preparing your dashboard"
      aria-hidden={exiting || undefined}
    >
      <div className="session-loading-content">
        <div className="session-loading-art" aria-hidden="true">
          <span className="session-loading-float session-loading-float-currency">₹</span>
          <span className="session-loading-float session-loading-float-trend">↗</span>
          <span className="session-loading-float session-loading-float-plus">+</span>
          <div className="session-loading-icon-stage">
            <span className="session-loading-ring-track" />
            <span className="session-loading-ring" />
            <span className="session-loading-ring-inner" />
            <img src="/icon-192.png" alt="" className="session-loading-icon" />
          </div>
        </div>
        <p className="session-loading-message">
          Preparing your dashboard<span className="session-loading-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>
        </p>
      </div>
    </div>
  );
}
