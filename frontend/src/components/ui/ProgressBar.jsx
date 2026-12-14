/**
 * Barre de progression pour afficher l'avancement des thèmes et cycles
 */
function ProgressBar({ currentRound, totalRounds, currentCycle, totalCycles }) {
  const completedRounds = Math.max(0, currentRound - 1);
  const percentage = totalRounds > 0 ? (completedRounds / totalRounds) * 100 : 0;
  const showCycles = currentCycle && totalCycles && totalCycles > 0;

  return (
    <div className="w-full max-w-md mx-auto">
      {/* Label avec Thème X / Y – Cycle A / B */}
      <div className="flex justify-between items-center mb-2 text-sm font-medium text-white/90">
        <span>
          Thème {currentRound} / {totalRounds}
        </span>
        {showCycles && (
          <span className="text-white/70">
            Cycle {currentCycle} / {totalCycles}
          </span>
        )}
      </div>

      {/* Barre de progression */}
      <div className="w-full h-3 bg-white/20 rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-indigo-400 to-pink-500 rounded-full transition-all duration-500 ease-out shadow-md"
          style={{ width: `${percentage}%` }}
        />
      </div>

      {/* Message de fin */}
      {currentRound === totalRounds && (
        <p className="text-center text-sm text-pink-200 font-semibold mt-2 animate-pulse">
          🏁 Dernier thème !
        </p>
      )}
    </div>
  );
}

export default ProgressBar;
