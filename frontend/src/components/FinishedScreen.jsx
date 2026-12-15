import { motion } from 'framer-motion';

/**
 * Écran de fin de partie amélioré :
 * - Podium Top 3 animé
 * - Classement complet
 * - Stats (meilleur maître, joueur le plus précis, meilleur coup)
 * - Récap des thèmes joués
 * - Boutons "Rejouer avec mêmes joueurs" et "Retour au lobby"
 */
function FinishedScreen({ room, playerName, onReplay, onLeave }) {
  const players = [...(room?.players || [])].sort((a, b) => b.score - a.score);
  const isParallelCycleMode = !!room?.game?.cycleMasters;

  // Top 3 pour le podium
  const top3 = players.slice(0, 3);
  // Rest du classement
  const rest = players.slice(3);

  // === Stats ===
  // En mode FFA parallèle, on peut dériver des stats depuis cycleMasters (dernier cycle uniquement, limité).
  // On conserve des stats qui marchent à partir de ce qu'on a sous la main.
  const bestMaster = (() => {
    if (!isParallelCycleMode) return null;
    // pointsWon par master → agréger par playerId sur le cycle courant (données du dernier cycle)
    const scoreByMaster = new Map();
    room.game.cycleMasters.forEach(m => {
      if (!m.scored) return;
      scoreByMaster.set(m.playerId, (scoreByMaster.get(m.playerId) || 0) + (m.pointsWon || 0));
    });
    let best = null;
    scoreByMaster.forEach((pts, pid) => {
      if (!best || pts > best.pts) best = { pid, pts };
    });
    if (!best) return null;
    const p = players.find(pp => pp.id === best.pid);
    return p ? { name: p.name, pts: best.pts } : null;
  })();

  // Meilleur coup : plus petite distance parmi toutes les guesses révélées
  const bestShot = (() => {
    if (!isParallelCycleMode) return null;
    let best = null;
    room.game.cycleMasters.forEach(m => {
      if (!m.scored) return;
      (m.guesses || []).forEach(g => {
        if (g.distance === undefined) return;
        if (!best || g.distance < best.distance) {
          const player = players.find(p => p.id === g.playerId);
          best = { distance: g.distance, playerName: player?.name || '—', guessValue: g.guessValue, targetValue: m.targetValue };
        }
      });
    });
    return best;
  })();

  // Joueur le plus précis : distance moyenne la plus basse sur ses guesses
  const mostPrecise = (() => {
    if (!isParallelCycleMode) return null;
    const stats = new Map();
    room.game.cycleMasters.forEach(m => {
      if (!m.scored) return;
      (m.guesses || []).forEach(g => {
        if (g.distance === undefined) return;
        const s = stats.get(g.playerId) || { total: 0, count: 0 };
        s.total += g.distance;
        s.count += 1;
        stats.set(g.playerId, s);
      });
    });
    let best = null;
    stats.forEach((s, pid) => {
      const avg = s.total / s.count;
      if (!best || avg < best.avg) {
        const p = players.find(pp => pp.id === pid);
        best = { pid, name: p?.name || '—', avg };
      }
    });
    return best;
  })();

  // Récap thèmes : dernier cycle (ce qu'on a en mémoire)
  const themesRecap = isParallelCycleMode
    ? room.game.cycleMasters.filter(m => m.scored).map(m => ({
        card: m.card,
        clue: m.clue,
        target: m.targetValue,
        masterName: m.playerName,
        topGuess: (m.guesses || []).reduce((acc, g) => (!acc || (g.distance ?? 999) < (acc.distance ?? 999) ? g : acc), null)
      }))
    : [];

  // Hauteurs indexées PAR RANG (1er, 2e, 3e) — pas par position visuelle
  const podiumHeights = ['h-44', 'h-32', 'h-24']; // 1er / 2e / 3e
  const podiumOrder = [top3[1], top3[0], top3[2]].filter(Boolean);

  return (
    <div className="min-h-screen p-4 themed-bg">
      <div className="max-w-4xl mx-auto">
        <motion.div
          className="text-center mb-6"
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <h1 className="text-5xl font-black text-white drop-shadow-2xl mb-2">
            🏁 Partie terminée !
          </h1>
          <p className="text-white/80 text-lg">
            Félicitations à {top3[0]?.name} !
          </p>
        </motion.div>

        {/* Podium */}
        {top3.length > 0 && (
          <div className="bg-white/10 backdrop-blur-xl rounded-3xl shadow-2xl p-6 mb-6 border border-white/20">
            <h2 className="text-xl font-bold text-white mb-4 text-center">🏆 Podium</h2>
            <div className="flex items-end justify-center gap-3 md:gap-6">
              {podiumOrder.map((p, visualIdx) => {
                const realRank = top3.indexOf(p);
                const medals = ['🥇', '🥈', '🥉'];
                const colors = [
                  'from-yellow-400 to-amber-600',
                  'from-gray-300 to-gray-500',
                  'from-amber-500 to-amber-800'
                ];
                return (
                  <motion.div
                    key={p.id}
                    className="flex flex-col items-center flex-1 max-w-[120px]"
                    initial={{ opacity: 0, y: 50 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.3 + visualIdx * 0.2, type: 'spring' }}
                  >
                    <motion.div
                      className="text-4xl mb-1"
                      animate={realRank === 0 ? { rotate: [0, -10, 10, -10, 0] } : {}}
                      transition={{ delay: 1, duration: 0.6 }}
                    >
                      {medals[realRank]}
                    </motion.div>
                    <div className={`w-full bg-gradient-to-t ${colors[realRank]} rounded-t-xl ${podiumHeights[realRank]} flex items-end justify-center p-2 shadow-xl`}>
                      <div className="text-white font-bold text-center">
                        <p className="text-sm md:text-base truncate max-w-[100px]">{p.name}</p>
                        <p className="text-2xl md:text-3xl font-black">{p.score}</p>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>
        )}

        {/* Classement complet */}
        {rest.length > 0 && (
          <motion.div
            className="bg-white/10 backdrop-blur-xl rounded-2xl shadow-xl p-4 mb-6 border border-white/20"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.8 }}
          >
            <h2 className="text-lg font-bold text-white mb-2">📋 Classement complet</h2>
            <ul className="space-y-1">
              {players.map((p, idx) => (
                <li
                  key={p.id}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg ${
                    p.name === playerName ? 'bg-white/20' : 'bg-white/5'
                  }`}
                >
                  <span className="text-white font-semibold">
                    #{idx + 1} {p.name}
                    {p.name === playerName && <span className="text-white/60 text-xs ml-1">(vous)</span>}
                  </span>
                  <span className="text-white font-black text-lg">{p.score}</span>
                </li>
              ))}
            </ul>
          </motion.div>
        )}

        {/* Stats */}
        {(bestMaster || bestShot || mostPrecise) && (
          <motion.div
            className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1 }}
          >
            {bestMaster && (
              <div className="bg-white/10 backdrop-blur-xl rounded-2xl p-4 border border-white/20 text-white">
                <p className="text-xs text-white/60 uppercase mb-1">🧙 Meilleur Maître</p>
                <p className="text-lg font-bold">{bestMaster.name}</p>
                <p className="text-xs text-white/70">{bestMaster.pts} pts gagnés en maître</p>
              </div>
            )}
            {mostPrecise && (
              <div className="bg-white/10 backdrop-blur-xl rounded-2xl p-4 border border-white/20 text-white">
                <p className="text-xs text-white/60 uppercase mb-1">🎯 Plus précis</p>
                <p className="text-lg font-bold">{mostPrecise.name}</p>
                <p className="text-xs text-white/70">Distance moyenne : {mostPrecise.avg.toFixed(1)}</p>
              </div>
            )}
            {bestShot && (
              <div className="bg-white/10 backdrop-blur-xl rounded-2xl p-4 border border-white/20 text-white">
                <p className="text-xs text-white/60 uppercase mb-1">💥 Meilleur coup</p>
                <p className="text-lg font-bold">{bestShot.playerName}</p>
                <p className="text-xs text-white/70">
                  {bestShot.guessValue} vs {bestShot.targetValue} (distance {bestShot.distance})
                </p>
              </div>
            )}
          </motion.div>
        )}

        {/* Récap thèmes */}
        {themesRecap.length > 0 && (
          <motion.div
            className="bg-white/10 backdrop-blur-xl rounded-2xl shadow-xl p-4 mb-6 border border-white/20"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1.2 }}
          >
            <h2 className="text-lg font-bold text-white mb-2">📚 Récap des thèmes (dernier cycle)</h2>
            <ul className="space-y-2 max-h-72 overflow-y-auto">
              {themesRecap.map((t, i) => (
                <li key={i} className="bg-white/10 p-3 rounded-lg border border-white/15">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-white font-bold text-sm truncate">
                        {t.card?.left} ↔ {t.card?.right}
                      </p>
                      <p className="text-white/90 text-xs mt-1 truncate">
                        <strong className="text-white">{t.masterName}</strong>
                        {' : '}
                        <span className="italic">« {t.clue || '—'} »</span>
                        <span className="text-white/70"> (cible : {t.target})</span>
                      </p>
                    </div>
                    {t.topGuess && (
                      <span className="text-xs bg-white/25 text-white font-semibold px-2 py-1 rounded-full whitespace-nowrap">
                        Meilleur : {t.topGuess.guessValue} ({t.topGuess.points} pts)
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </motion.div>
        )}

        {/* Boutons */}
        <motion.div
          className="flex flex-col sm:flex-row gap-3 justify-center"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1.4 }}
        >
          <motion.button
            onClick={onReplay}
            className="flex-1 px-6 py-3 bg-gradient-to-r from-green-500 to-emerald-600 text-white rounded-xl font-bold text-base shadow-lg hover:shadow-xl transition"
            whileHover={{ scale: 1.02, y: -2 }}
            whileTap={{ scale: 0.98 }}
          >
            🔄 Rejouer avec les mêmes joueurs
          </motion.button>
          <motion.button
            onClick={onLeave}
            className="flex-1 px-6 py-3 bg-white/15 hover:bg-white/25 backdrop-blur-sm text-white rounded-xl font-bold text-base border border-white/30 transition"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
          >
            ← Retour au lobby
          </motion.button>
        </motion.div>
      </div>
    </div>
  );
}

export default FinishedScreen;
