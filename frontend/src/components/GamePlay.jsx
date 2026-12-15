import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Dial from './Dial';
import Timer from './ui/Timer';
import ProgressBar from './ui/ProgressBar';
import ConfettiEffect from './ui/ConfettiEffect';
import ScorePulse from './ui/ScorePulse';
import Chat from './Chat';
import FinishedScreen from './FinishedScreen';
import useTimer from '../hooks/useTimer';
import useHaptic from '../hooks/useHaptic';
import useSound from '../hooks/useSound';

/**
 * Composant principal du jeu en cours
 */
function GamePlay({ room, socket, playerName, onLeaveRoom }) {
  const [currentRoom, setCurrentRoom] = useState(room);
  const [dialValue, setDialValue] = useState(10); // Valeur entre 1-20, initialisée à 10
  const [clueText, setClueText] = useState('');
  const [targetValue, setTargetValue] = useState(null);
  const [showResult, setShowResult] = useState(false);
  const [lastResult, setLastResult] = useState(null);
  const [triggerConfetti, setTriggerConfetti] = useState(0); // Counter pour trigger confetti
  const [countdown, setCountdown] = useState(null); // Compte à rebours pour progression auto
  const [hasSubmitted, setHasSubmitted] = useState(false); // Le joueur a-t-il déjà soumis sa réponse ?
  const progressingRef = useRef(false); // Guard pour éviter double progression
  const timeoutRef = useRef(null); // Ref pour le timeout de progression auto
  // Infos privées pour le mode FFA parallèle (card + target personnels du joueur)
  const [myMasterInfo, setMyMasterInfo] = useState(null);

  const game = currentRoom?.game;
  const currentPlayer = currentRoom?.players?.find(p => p.name === playerName);
  const gameMode = currentRoom?.settings?.gameMode || 'ffa';
  const isTeamsMode = gameMode === 'teams';
  const isSoloMode = gameMode === 'solo';
  const isParallelCycleMode = !!game?.cycleMasters;

  // Nouvelles dérivations pour le mode FFA parallèle
  const myMaster = isParallelCycleMode
    ? game?.cycleMasters?.find(m => m.playerId === currentPlayer?.id)
    : null;
  const currentCycleMaster = isParallelCycleMode && typeof game?.currentMasterIndex === 'number'
    ? game.cycleMasters[game.currentMasterIndex]
    : null;

  // isPsychic : en mode séquentiel = celui qui a psychicId, en FFA parallèle = je suis le currentMaster révélé
  const isPsychic = isParallelCycleMode
    ? (currentCycleMaster && currentPlayer && currentCycleMaster.playerId === currentPlayer.id)
    : currentPlayer?.id === game?.psychicId;

  const psychicPlayer = isParallelCycleMode
    ? (currentCycleMaster ? currentRoom?.players?.find(p => p.id === currentCycleMaster.playerId) : null)
    : currentRoom?.players?.find(p => p.id === game?.psychicId);

  const currentTeam = game?.currentTeam;
  const isMyTeamPlaying = isTeamsMode && currentPlayer?.team === currentTeam;
  const canPlay = !isPsychic && (!isTeamsMode || isMyTeamPlaying);

  // === Helpers unifiés pour l'affichage (mode séquentiel vs FFA parallèle) ===
  const phase = currentRoom?.gameState; // 'collecting' | 'guessing' | 'revealing' | 'scoring' | 'playing' | 'finished'
  const isCollectingPhase = phase === 'collecting';
  const isGuessingPhase = phase === 'guessing';
  const isRevealPhase = phase === 'revealing' || phase === 'scoring';

  // Carte à afficher au centre
  const displayedCard = isParallelCycleMode
    ? (isCollectingPhase ? myMaster?.card : currentCycleMaster?.card)
    : game?.currentCard;

  // Indice à afficher (en phase guessing/reveal pour FFA)
  const displayedClue = isParallelCycleMode
    ? currentCycleMaster?.clue
    : game?.clue;

  // Cible à afficher au maître
  const displayedTarget = isParallelCycleMode
    ? (isCollectingPhase ? myMaster?.targetValue : currentCycleMaster?.targetValue)
    : (targetValue ?? game?.targetValue);

  // Guesses à afficher (pour "N/M ont validé" ou reveal)
  const displayedGuesses = isParallelCycleMode
    ? (currentCycleMaster?.guesses || [])
    : (game?.guesses || []);

  // Est-ce qu'on doit afficher la zone de saisie d'indice ?
  const showClueInput = isParallelCycleMode
    ? (isCollectingPhase && myMaster && !myMaster.clue)
    : (isPsychic && !game?.clue && !isSoloMode && phase === 'playing');

  // Nombre de joueurs attendus pour les guesses sur le maître courant
  const expectedGuessersCount = isParallelCycleMode && currentCycleMaster
    ? currentRoom?.players?.filter(p => p.id !== currentCycleMaster.playerId && !p.disconnected).length || 0
    : currentRoom?.players?.filter(p => p.id !== game?.psychicId && !p.disconnected).length || 0;

  const answeredCount = displayedGuesses.filter(g => g.hasAnswered || g.guessValue !== undefined).length;

  // Est-ce que l'hôte doit voir "Maître suivant" (phase scoring en FFA parallèle)
  const isHost = currentPlayer?.isHost;
  const canAdvance = isHost && isParallelCycleMode && phase === 'scoring';
  const isLastMasterOfCycle = isParallelCycleMode && game && game.currentMasterIndex !== null &&
    game.currentMasterIndex + 1 >= (game.cycleMasters?.length || 0);
  const isLastCycle = isParallelCycleMode && game && game.currentCycle >= game.totalCycles;

  // Hook pour gérer le timer
  const timerEnabled = currentRoom?.settings?.timerEnabled && currentRoom?.gameState === 'playing';
  // Utiliser le bon timer selon si on attend l'indice (psychic) ou la réponse (joueurs)
  const isWaitingForClue = !game?.clue;
  const timerDuration = isWaitingForClue
    ? currentRoom?.settings?.psychicTimerDuration
    : currentRoom?.settings?.playersTimerDuration;
  const { remainingTime, isExpired } = useTimer(socket, timerDuration, timerEnabled);

  // Hook pour feedback haptique
  const { feedback: haptic } = useHaptic();
  const sound = useSound();

  // Écouter les mises à jour du jeu
  useEffect(() => {
    if (!socket) return;

    // Handlers stockés localement pour pouvoir les retirer spécifiquement au cleanup
    const handleRoomUpdated = (updatedRoom) => {
      setCurrentRoom(updatedRoom);
    };

    const handleGameStarted = ({ room: updatedRoom }) => {
      setCurrentRoom(updatedRoom);
      setShowResult(false);
      setLastResult(null);
      setDialValue(10);
      setClueText('');
      setHasSubmitted(false);
    };

    const handleTargetRevealed = ({ targetValue: target }) => {
      setTargetValue(target);
    };

    const handleClueSubmitted = ({ room: updatedRoom }) => {
      setCurrentRoom(updatedRoom);
    };

    const handleResultRevealed = ({ result, room: updatedRoom }) => {
      setCurrentRoom(updatedRoom);
      setLastResult(result);
      setShowResult(true);
      if (!isPsychic) {
        setTargetValue(result.targetValue);
      }

      if (result.zone === 'green') {
        setTriggerConfetti(prev => prev + 1);
        haptic.success();
        sound.playSuccess();
      } else if (result.zone === 'yellow' || result.zone === 'orange') {
        haptic.medium();
        sound.playValidate();
      } else {
        haptic.error();
        sound.playError();
      }
    };

    const handleRoundStarted = ({ room: updatedRoom }) => {
      setCurrentRoom(updatedRoom);
      setShowResult(false);
      setLastResult(null);
      setDialValue(10);
      setClueText('');
      setTargetValue(null);
      setHasSubmitted(false);
      progressingRef.current = false;
    };

    const handleGameFinished = ({ room: updatedRoom }) => {
      setCurrentRoom(updatedRoom);
      sound.playFinish();
    };

    const handleGameReset = ({ room: updatedRoom }) => {
      setCurrentRoom(updatedRoom);
      setShowResult(false);
      setLastResult(null);
      setDialValue(10);
      setClueText('');
      setTargetValue(null);
      setHasSubmitted(false);
      setCountdown(null);
      progressingRef.current = false;
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };

    const handleCardRefreshed = ({ room: updatedRoom }) => {
      setCurrentRoom(updatedRoom);
    };

    const handleGuessAccepted = () => {
      setHasSubmitted(true);
    };

    // === FFA parallèle ===
    const handleYourMasterInfo = ({ card, targetValue }) => {
      // Chaque joueur reçoit SON card + SA cible pour la phase collecting
      setMyMasterInfo({ card, targetValue });
    };

    const handleMasterRevealStart = ({ room: updatedRoom } = {}) => {
      // Mettre à jour la room pour que currentMasterIndex change partout
      if (updatedRoom) setCurrentRoom(updatedRoom);
      // Reset de l'état de guess pour les joueurs
      setHasSubmitted(false);
      setDialValue(10);
      setShowResult(false);
      setLastResult(null);
      sound.playReveal();
    };

    const handleCycleStarted = ({ room: updatedRoom } = {}) => {
      // Nouveau cycle : reset tout et attente de 'your-master-info'
      if (updatedRoom) setCurrentRoom(updatedRoom);
      setHasSubmitted(false);
      setClueText('');
      setDialValue(10);
      setShowResult(false);
      setLastResult(null);
      setMyMasterInfo(null); // sera redéfini par 'your-master-info'
    };

    const handleClueAccepted = () => {
      // Confirmation privée que l'indice a été accepté
      setClueText('');
    };

    socket.on('room-updated', handleRoomUpdated);
    socket.on('game-started', handleGameStarted);
    socket.on('target-revealed', handleTargetRevealed);
    socket.on('clue-submitted', handleClueSubmitted);
    socket.on('result-revealed', handleResultRevealed);
    socket.on('round-started', handleRoundStarted);
    socket.on('game-finished', handleGameFinished);
    socket.on('game-reset', handleGameReset);
    socket.on('card-refreshed', handleCardRefreshed);
    socket.on('guess-accepted', handleGuessAccepted);
    socket.on('your-master-info', handleYourMasterInfo);
    socket.on('master-reveal-start', handleMasterRevealStart);
    socket.on('cycle-started', handleCycleStarted);
    socket.on('clue-accepted', handleClueAccepted);

    return () => {
      socket.off('room-updated', handleRoomUpdated);
      socket.off('game-started', handleGameStarted);
      socket.off('target-revealed', handleTargetRevealed);
      socket.off('clue-submitted', handleClueSubmitted);
      socket.off('result-revealed', handleResultRevealed);
      socket.off('round-started', handleRoundStarted);
      socket.off('game-finished', handleGameFinished);
      socket.off('game-reset', handleGameReset);
      socket.off('card-refreshed', handleCardRefreshed);
      socket.off('guess-accepted', handleGuessAccepted);
      socket.off('your-master-info', handleYourMasterInfo);
      socket.off('master-reveal-start', handleMasterRevealStart);
      socket.off('cycle-started', handleCycleStarted);
      socket.off('clue-accepted', handleClueAccepted);
    };
  }, [socket, isPsychic]);

  // Soumettre l'indice (psychique)
  const handleSubmitClue = () => {
    if (!clueText.trim()) {
      alert('Veuillez entrer un indice');
      return;
    }

    socket.emit('submit-clue', {
      roomCode: currentRoom.code,
      clue: clueText.trim()
    });
  };

  // Soumettre la réponse (joueurs)
  const handleSubmitGuess = () => {
    socket.emit('submit-guess', {
      roomCode: currentRoom.code,
      value: dialValue
    });
    sound.playValidate();
    setHasSubmitted(true); // Marquer comme soumis
  };

  // Passer au tour suivant
  const handleNextRound = () => {
    socket.emit('next-round', {
      roomCode: currentRoom.code
    });
  };

  // Le maître change de thème/carte
  const handleRefreshCard = () => {
    socket.emit('refresh-card', {
      roomCode: currentRoom.code
    });
  };

  // Passer au tour suivant avec le même thème
  const handleNextRoundSameCard = () => {
    socket.emit('next-round-same-card', {
      roomCode: currentRoom.code
    });
  };

  // Auto-progression après 6 secondes en mode scoring (désactivée en FFA parallèle)
  useEffect(() => {
    const autoProgress = currentRoom?.settings?.autoProgressRounds !== false && !isParallelCycleMode;

    if (currentRoom?.gameState === 'scoring' && showResult && autoProgress) {
      // Si un timeout est déjà en cours, ne pas en créer un nouveau
      if (timeoutRef.current) {
        return;
      }

      // Compte à rebours de 6 secondes
      setCountdown(6);

      const countdownInterval = setInterval(() => {
        setCountdown((prev) => {
          if (prev === null || prev <= 1) {
            clearInterval(countdownInterval);
            return null;
          }
          return prev - 1;
        });
      }, 1000);

      const timer = setTimeout(() => {
        // Guard pour éviter double progression
        if (!progressingRef.current) {
          progressingRef.current = true;
          socket.emit('next-round', {
            roomCode: currentRoom.code
          });
        }
        timeoutRef.current = null; // Clear la ref après l'appel
      }, 6000); // 6 secondes

      timeoutRef.current = timer; // Stocker le timeout

      return () => {
        clearTimeout(timer);
        clearInterval(countdownInterval);
        setCountdown(null);
        if (timeoutRef.current === timer) {
          timeoutRef.current = null;
        }
      };
    } else {
      setCountdown(null);
    }
  }, [currentRoom?.gameState, showResult, socket, currentRoom?.code, currentRoom?.settings?.autoProgressRounds]);

  // Rejouer - Redémarrer directement une nouvelle partie
  const handleResetGame = () => {
    // Reset puis redémarrer
    socket.emit('reset-game', {
      roomCode: currentRoom.code
    });

    // Attendre un peu puis démarrer automatiquement
    setTimeout(() => {
      socket.emit('start-game', {
        roomCode: currentRoom.code
      });
    }, 500);
  };

  // Déterminer la couleur de la zone selon le score
  const getZoneColor = (zone) => {
    switch (zone) {
      case 'green':
        return 'bg-green-100 border-green-500 text-green-800';
      case 'yellow':
        return 'bg-yellow-100 border-yellow-500 text-yellow-800';
      case 'orange':
        return 'bg-orange-100 border-orange-500 text-orange-800';
      default:
        return 'bg-gray-100 border-gray-500 text-gray-800';
    }
  };

  // Obtenir le message selon la distance
  const getDistanceMessage = (distance) => {
    if (distance === 0) return ' PARFAIT ! Valeur exacte !';
    if (distance === 1) return ' Très proche !';
    if (distance === 2) return ' Proche';
    return ' Trop loin...';
  };

  // Affichage selon l'état du jeu
  if (currentRoom.gameState === 'finished') {
    // Nouvel écran de fin unifié (podium + stats + récap + boutons)
    // Utilisé pour tous les modes maintenant.
    const handleReplay = () => {
      socket.emit('reset-game', { roomCode: currentRoom.code });
    };
    return (
      <FinishedScreen
        room={currentRoom}
        playerName={playerName}
        onReplay={handleReplay}
        onLeave={onLeaveRoom}
      />
    );
  }

  if (false && currentRoom.gameState === 'finished') {
    // Partie terminée - affichage des scores finaux (ancien, désactivé)
    if (isTeamsMode) {
      // Mode par équipe : afficher les scores des équipes
      const blueScore = currentRoom.teams?.blue?.score || 0;
      const redScore = currentRoom.teams?.red?.score || 0;
      const winner = blueScore > redScore ? 'blue' : redScore > blueScore ? 'red' : 'tie';

      return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-purple-50 to-pink-100">
          <div className="max-w-2xl w-full">
            <div className="bg-white rounded-2xl shadow-xl p-8">
              <h2 className="text-4xl font-bold text-center mb-6 text-purple-800">
                 Partie terminée !
              </h2>

              {/* Résultat */}
              {winner !== 'tie' && (
                <div className="text-center mb-6">
                  <p className="text-2xl font-bold text-gray-800">
                    🏆 Équipe {winner === 'blue' ? 'Bleue' : 'Rouge'} gagne !
                  </p>
                </div>
              )}
              {winner === 'tie' && (
                <div className="text-center mb-6">
                  <p className="text-2xl font-bold text-gray-800">
                    🤝 Égalité !
                  </p>
                </div>
              )}

              {/* Scores des équipes */}
              <div className="space-y-4 mb-8">
                {/* Équipe Bleue */}
                <div className={`p-6 rounded-lg ${winner === 'blue' ? 'bg-gradient-to-r from-blue-100 to-blue-200 border-4 border-blue-500' : 'bg-blue-50 border-2 border-blue-300'}`}>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-2xl font-bold text-blue-800">🔵 Équipe Bleue</h3>
                    <div className="flex items-center gap-1">
                      <ScorePulse value={blueScore} className="text-3xl font-bold text-blue-800" />
                      <span className="text-3xl font-bold text-blue-800">pts</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    {currentRoom.players.filter(p => p.team === 'blue').map(player => (
                      <div key={player.id} className="text-sm text-blue-700">
                        • {player.name} {player.name === playerName && '(Vous)'}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Équipe Rouge */}
                <div className={`p-6 rounded-lg ${winner === 'red' ? 'bg-gradient-to-r from-red-100 to-red-200 border-4 border-red-500' : 'bg-red-50 border-2 border-red-300'}`}>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-2xl font-bold text-red-800">🔴 Équipe Rouge</h3>
                    <div className="flex items-center gap-1">
                      <ScorePulse value={redScore} className="text-3xl font-bold text-red-800" />
                      <span className="text-3xl font-bold text-red-800">pts</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    {currentRoom.players.filter(p => p.team === 'red').map(player => (
                      <div key={player.id} className="text-sm text-red-700">
                        • {player.name} {player.name === playerName && '(Vous)'}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex gap-4">
                <button
                  onClick={handleResetGame}
                  className="flex-1 py-3 px-6 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-lg font-semibold hover:from-purple-700 hover:to-pink-700 transition"
                >
                   Rejouer
                </button>
                <button
                  onClick={onLeaveRoom}
                  className="flex-1 py-3 px-6 bg-gray-300 text-gray-700 rounded-lg font-semibold hover:bg-gray-400 transition"
                >
                   Quitter
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    } else {
      // Mode chacun pour soi : afficher les scores individuels
      const sortedPlayers = [...currentRoom.players].sort((a, b) => b.score - a.score);

      return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-purple-50 to-pink-100">
          <div className="max-w-2xl w-full">
            <div className="bg-white rounded-2xl shadow-xl p-8">
              <h2 className="text-4xl font-bold text-center mb-6 text-purple-800">
                 Partie terminée !
              </h2>

              {/* Podium */}
              <div className="space-y-3 mb-8">
                {sortedPlayers.map((player, index) => (
                  <div
                    key={player.id}
                    className={`flex items-center justify-between p-4 rounded-lg ${
                      index === 0
                        ? 'bg-gradient-to-r from-yellow-100 to-yellow-200 border-2 border-yellow-400'
                        : index === 1
                        ? 'bg-gradient-to-r from-gray-100 to-gray-200 border-2 border-gray-400'
                        : index === 2
                        ? 'bg-gradient-to-r from-orange-100 to-orange-200 border-2 border-orange-400'
                        : 'bg-gray-50 border border-gray-300'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">
                        {index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `${index + 1}.`}
                      </span>
                      <span className="font-semibold">{player.name}</span>
                      {player.name === playerName && (
                        <span className="text-sm text-purple-600">(Vous)</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <ScorePulse value={player.score} className="text-2xl font-bold" />
                      <span className="text-2xl font-bold">pts</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Actions */}
              <div className="flex gap-4">
                <button
                  onClick={handleResetGame}
                  className="flex-1 py-3 px-6 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-lg font-semibold hover:from-purple-700 hover:to-pink-700 transition"
                >
                   Rejouer
                </button>
                <button
                  onClick={onLeaveRoom}
                  className="flex-1 py-3 px-6 bg-gray-300 text-gray-700 rounded-lg font-semibold hover:bg-gray-400 transition"
                >
                   Quitter
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }
  }

  return (
    <div className="min-h-screen relative overflow-hidden p-2">
      {/* Fond dégradé animé adouci */}
      <div className="absolute inset-0 themed-bg">
        <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGRlZnM+PHBhdHRlcm4gaWQ9ImdyaWQiIHdpZHRoPSI2MCIgaGVpZ2h0PSI2MCIgcGF0dGVyblVuaXRzPSJ1c2VyU3BhY2VPblVzZSI+PHBhdGggZD0iTSAxMCAwIEwgMCAwIDAgMTAiIGZpbGw9Im5vbmUiIHN0cm9rZT0id2hpdGUiIHN0cm9rZS1vcGFjaXR5PSIwLjA1IiBzdHJva2Utd2lkdGg9IjEiLz48L3BhdHRlcm4+PC9kZWZzPjxyZWN0IHdpZHRoPSIxMDAlIiBoZWlnaHQ9IjEwMCUiIGZpbGw9InVybCgjZ3JpZCkiLz48L3N2Zz4=')] opacity-50"></div>
        <motion.div
          className="absolute top-20 right-20 w-96 h-96 bg-blue-400/20 rounded-full blur-3xl"
          animate={{ x: [0, 50, 0], y: [0, -30, 0] }}
          transition={{ duration: 20, repeat: Infinity }}
        />
        <motion.div
          className="absolute bottom-20 left-20 w-80 h-80 bg-pink-400/20 rounded-full blur-3xl"
          animate={{ x: [0, -40, 0], y: [0, 40, 0] }}
          transition={{ duration: 25, repeat: Infinity }}
        />
      </div>

      {/* Confetti effect sur zone verte */}
      <ConfettiEffect trigger={triggerConfetti} />

      <div className="max-w-6xl mx-auto relative z-10">
        {/* En-tête amélioré */}
        <div className="bg-white/10 backdrop-blur-xl rounded-2xl shadow-2xl p-3 mb-3 border border-white/20">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-2xl font-black text-white drop-shadow-lg">
                🌊 WaveLength
              </h2>
              <p className="text-sm font-semibold text-white/80">
                Room: <span className="font-mono font-bold bg-white/20 px-2 py-0.5 rounded">{currentRoom.code}</span>
              </p>
            </div>

            {/* Barre de progression */}
            <div className="flex-1 min-w-[200px] max-w-md">
              <ProgressBar
                currentRound={game?.currentRound || 1}
                totalRounds={game?.totalRounds || 1}
                currentCycle={game?.currentCycle}
                totalCycles={game?.totalCycles}
              />
            </div>

            {/* Timer si activé */}
            {timerEnabled && timerDuration && (
              <div>
                <Timer
                  duration={timerDuration}
                  remainingTime={remainingTime}
                  isActive={timerEnabled}
                />
              </div>
            )}

            <motion.button
              onClick={onLeaveRoom}
              className="px-4 py-2 text-sm font-bold bg-white/20 hover:bg-white/30 backdrop-blur-sm rounded-xl transition border border-white/30 text-white"
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
            >
              ← Quitter
            </motion.button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {/* Colonne gauche - Joueurs et scores */}
          <div className="lg:col-span-1">
            <div className="bg-white/10 backdrop-blur-xl rounded-2xl shadow-2xl p-3 mb-3 border border-white/20">
              {isTeamsMode ? (
                <>
                  <h3 className="text-sm font-semibold mb-2">🎯 Équipes</h3>
                  <div className="space-y-2">
                    {/* Équipe Bleue */}
                    <div className={`p-2 rounded-lg ${currentTeam === 'blue' ? 'bg-blue-100 border-2 border-blue-500' : 'bg-blue-50 border border-blue-300'}`}>
                      <div className="flex items-center justify-between mb-1">
                        <h4 className="font-bold text-sm text-blue-800">🔵 Bleue</h4>
                        <ScorePulse value={currentRoom.teams?.blue?.score || 0} className="font-bold text-sm text-blue-800" />
                      </div>
                      {currentTeam === 'blue' && (
                        <p className="text-xs text-blue-600 mb-1">▶ À leur tour</p>
                      )}
                      <div className="space-y-0.5">
                        {currentRoom.players.filter(p => p.team === 'blue').map((player) => (
                          <div
                            key={player.id}
                            className={`flex items-center justify-between px-2 py-1 rounded ${
                              player.id === game?.psychicId
                                ? 'bg-purple-200 border border-purple-400'
                                : 'bg-white'
                            }`}
                          >
                            <p className="text-sm">
                              {player.name}
                              {player.name === playerName && ' (Vous)'}
                              {player.id === game?.psychicId && ' 🧙'}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Équipe Rouge */}
                    <div className={`p-2 rounded-lg ${currentTeam === 'red' ? 'bg-red-100 border-2 border-red-500' : 'bg-red-50 border border-red-300'}`}>
                      <div className="flex items-center justify-between mb-1">
                        <h4 className="font-bold text-sm text-red-800">🔴 Rouge</h4>
                        <ScorePulse value={currentRoom.teams?.red?.score || 0} className="font-bold text-sm text-red-800" />
                      </div>
                      {currentTeam === 'red' && (
                        <p className="text-xs text-red-600 mb-1">▶ À leur tour</p>
                      )}
                      <div className="space-y-0.5">
                        {currentRoom.players.filter(p => p.team === 'red').map((player) => (
                          <div
                            key={player.id}
                            className={`flex items-center justify-between px-2 py-1 rounded ${
                              player.id === game?.psychicId
                                ? 'bg-purple-200 border border-purple-400'
                                : 'bg-white'
                            }`}
                          >
                            <p className="text-sm">
                              {player.name}
                              {player.name === playerName && ' (Vous)'}
                              {player.id === game?.psychicId && ' 🧙'}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <h3 className="text-sm font-semibold mb-2">👥 Joueurs</h3>
                  <div className="space-y-1">
                    {currentRoom.players.map((player) => {
                      const hasAnswered = game?.guesses?.some(g => g.playerId === player.id && (g.hasAnswered || g.guessValue !== undefined));
                      return (
                        <div
                          key={player.id}
                          className={`flex items-center justify-between p-2 rounded-lg ${
                            player.disconnected
                              ? 'bg-gray-100 opacity-60'
                              : player.id === game?.psychicId
                              ? 'bg-purple-100 border-2 border-purple-400'
                              : player.name === playerName
                              ? 'bg-blue-50 border border-blue-300'
                              : 'bg-gray-50'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <div>
                              <p className="font-medium text-sm text-gray-800">
                                {player.name}
                                {player.name === playerName && ' (Vous)'}
                                {player.disconnected && (
                                  <span className="text-red-600 ml-1 text-xs">(Déco)</span>
                                )}
                              </p>
                              {player.id === game?.psychicId && (
                                <p className="text-xs text-purple-600"> Maitre</p>
                              )}
                            </div>
                            {/* Pastille verte si le joueur a répondu */}
                            {hasAnswered && player.id !== game?.psychicId && currentRoom?.gameState === 'playing' && (
                              <span className="inline-block w-3 h-3 bg-green-500 rounded-full" title="A répondu"></span>
                            )}
                          </div>
                          <ScorePulse value={player.score} className="font-bold text-sm text-gray-800" />
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
             {/* Indice affiché (mode séquentiel ou maître courant en FFA) */}
            {displayedClue && (
              <div className="bg-blue-100 border-2 border-blue-400 rounded-lg p-3 mb-3">
                <h3 className="text-sm font-semibold text-blue-800 mb-1">
                   Indice de {psychicPlayer?.name}
                </h3>
                <p className="text-lg font-bold text-blue-900">"{displayedClue}"</p>
              </div>
            )}
          </div>

          {/* Colonne centrale - Jeu */}
          <div className="lg:col-span-2">
            {/* Carte actuelle - affichée selon le mode */}
            {displayedCard && (
              <div className="bg-white/10 backdrop-blur-xl rounded-2xl shadow-2xl p-3 mb-3 border border-white/20">
                <div className="flex items-center justify-center gap-2 mb-2">
                  <h3 className="text-center text-sm font-bold text-white">
                    🎯 Thème
                    {isParallelCycleMode && isGuessingPhase && currentCycleMaster && (
                      <span className="ml-2 text-xs font-normal text-white/70">
                        de {currentCycleMaster.playerName}
                      </span>
                    )}
                    {isParallelCycleMode && isCollectingPhase && (
                      <span className="ml-2 text-xs font-normal text-white/70">(le vôtre)</span>
                    )}
                  </h3>
                  {showClueInput && (
                    <motion.button
                      onClick={handleRefreshCard}
                      className="px-2 py-1 bg-purple-500/40 hover:bg-purple-500/60 text-white rounded-md text-xs font-semibold border border-purple-300/50 transition"
                      whileHover={{ scale: 1.05, rotate: 180 }}
                      whileTap={{ scale: 0.95 }}
                      title="Changer de thème"
                    >
                      🔀
                    </motion.button>
                  )}
                </div>
                <div className="flex justify-between items-center gap-2">
                  <div className="flex-1 text-center">
                    <div className="bg-blue-100 rounded-lg p-2 border-2 border-blue-300">
                      <p className="text-xs font-bold text-blue-800">
                        {displayedCard.left}
                      </p>
                    </div>
                  </div>
                  <div className="text-lg text-gray-400">↔</div>
                  <div className="flex-1 text-center">
                    <div className="bg-orange-100 rounded-lg p-2 border-2 border-orange-300">
                      <p className="text-xs font-bold text-orange-800">
                        {displayedCard.right}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Zone saisie indice — unifie les 2 modes */}
            {showClueInput && (
              <div className="bg-purple-100 border-2 border-purple-400 rounded-lg p-3 mb-3">
                <h3 className="text-lg font-bold text-purple-800 mb-2">
                  Vous êtes le Maitre !
                </h3>
                <p className="text-gray-700 mb-1">
                  La valeur secrète est : <strong className="text-2xl text-purple-900">
                    {displayedTarget != null ? displayedTarget : '...'}
                  </strong>
                </p>
                <p className="text-xs text-gray-600 mb-2">
                  {isTeamsMode
                    ? `Donnez un indice pour aider votre équipe ${currentPlayer?.team === 'blue' ? '🔵 Bleue' : '🔴 Rouge'} à deviner cette valeur (entre 1 et 20).`
                    : 'Donnez un indice pour aider les autres à deviner cette valeur (entre 1 et 20).'}
                </p>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={clueText}
                    onChange={(e) => setClueText(e.target.value)}
                    placeholder="Votre indice..."
                    maxLength={50}
                    className="flex-1 px-3 py-2 text-sm border-2 border-purple-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent outline-none"
                    onKeyPress={(e) => e.key === 'Enter' && handleSubmitClue()}
                  />
                  <button
                    onClick={handleSubmitClue}
                    className="px-4 py-2 text-sm bg-purple-600 text-white rounded-lg font-semibold hover:bg-purple-700 transition"
                  >
                    Envoyer
                  </button>
                </div>
              </div>
            )}

            {/* Phase collecting FFA : afficher "N/M joueurs ont donné leur indice" */}
            {isParallelCycleMode && isCollectingPhase && myMaster && myMaster.clue && (
              <div className="bg-blue-50 border-2 border-blue-300 rounded-lg p-3 mb-3">
                <p className="text-blue-800 text-sm font-semibold">
                  ✓ Votre indice "{myMaster.clue}" a été envoyé.
                </p>
                <p className="text-blue-700 text-xs mt-1">
                  {game.cycleMasters.filter(m => m.clue).length}/{game.cycleMasters.length} joueurs ont donné leur indice.
                  En attente des autres...
                </p>
              </div>
            )}

            {/* Zone solo */}
            {isSoloMode && (
              <div className="bg-purple-100 border-2 border-purple-400 rounded-lg p-3 mb-3">
                <h3 className="text-lg font-bold text-purple-800 mb-2">
                  🎮 Mode Solo
                </h3>
                <p className="text-gray-700 mb-2">
                  La valeur secrète est : <strong className="text-3xl text-purple-900">
                    {targetValue !== null ? targetValue : (game?.targetValue !== null && game?.targetValue !== undefined ? game.targetValue : '...')}
                  </strong>
                </p>
                <p className="text-xs text-gray-600 mb-3">
                  Faites deviner cette valeur aux autres joueurs à partir du thème ci-dessus. Passez ensuite le téléphone !
                </p>
                <div className="flex gap-2">
                  <motion.button
                    onClick={handleNextRoundSameCard}
                    className="flex-1 px-4 py-2 text-sm bg-purple-500 hover:bg-purple-600 text-white rounded-lg font-semibold transition"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                  >
                    🔄 Même thème, nouvelle valeur
                  </motion.button>
                  <motion.button
                    onClick={handleNextRound}
                    className="flex-1 px-4 py-2 text-sm bg-indigo-500 hover:bg-indigo-600 text-white rounded-lg font-semibold transition"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                  >
                    ▶ Thème suivant
                  </motion.button>
                </div>
              </div>
            )}

            {/* Cadran - visible pendant guessing (FFA), playing (séquentiel) ou pour le maître (toujours) */}
            {!showResult && !isCollectingPhase && displayedCard && (
              <div className="bg-white/5 backdrop-blur-lg rounded-2xl shadow-2xl p-4 mb-3 border border-white/10">
                <Dial
                  value={dialValue}
                  onValueChange={setDialValue}
                  targetValue={isPsychic ? (displayedTarget ?? null) : null}
                  showTarget={isPsychic}
                  showColoredZones={isPsychic && !displayedClue}
                  disabled={isPsychic || !displayedClue || (isTeamsMode && !isMyTeamPlaying)}
                />

                {/* Bouton de validation (joueurs qui peuvent jouer, après l'indice) */}
                {canPlay && displayedClue && (
                  <div className="mt-3 text-center">
                    {!hasSubmitted ? (
                      <button
                        onClick={handleSubmitGuess}
                        className="px-6 py-3 bg-gradient-to-r from-green-500 to-emerald-600 text-white rounded-lg font-bold text-base hover:from-green-600 hover:to-emerald-700 transition shadow-lg"
                      >
                        ✓ Valider : {dialValue}
                      </button>
                    ) : (
                      <div className="bg-blue-50 border-2 border-blue-300 rounded-lg p-3">
                        <p className="text-blue-800 text-sm font-semibold">
                          ⏳ En attente des autres joueurs...
                        </p>
                        <p className="text-blue-700 text-xs mt-1">
                          {answeredCount}/{expectedGuessersCount} joueurs ont validé
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Indicateur "N/M ont validé" visible pour le maître aussi */}
                {isPsychic && displayedClue && !showResult && !isSoloMode && (
                  <div className="mt-3 text-center">
                    <div className="bg-purple-100/30 backdrop-blur-sm border border-purple-300/40 rounded-lg p-2">
                      <p className="text-white text-sm">
                        ⏳ {answeredCount}/{expectedGuessersCount} joueurs ont validé
                      </p>
                    </div>
                  </div>
                )}

                {!displayedClue && !isPsychic && !isParallelCycleMode && (
                  <div className="mt-3 text-center">
                    <p className="text-gray-600 text-xs">
                      Attendez l'indice du Maitre...
                    </p>
                  </div>
                )}

                {isTeamsMode && !isPsychic && !isMyTeamPlaying && displayedClue && (
                  <div className="mt-3 text-center">
                    <p className="text-gray-600 text-xs">
                      C'est au tour de l'équipe {currentTeam === 'blue' ? 'Bleue' : 'Rouge'}. Attendez votre tour...
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Résultat */}
            {showResult && lastResult && (
              <div className="bg-white rounded-lg shadow-lg p-2 mb-2">
                <h3 className="text-base font-bold text-center mb-2">
                   Résultat du tour
                </h3>

                {/* Mode teams ou résultat unique */}
                {(!lastResult.guesses || lastResult.guesses.length === 1) && (
                  <>
                    {/* Cadran avec cible révélée */}
                    <Dial
                      value={lastResult.guesses?.[0]?.guessValue || lastResult.guessValue || 10}
                      onValueChange={() => {}}
                      targetValue={lastResult.targetValue}
                      showTarget={true}
                      disabled={true}
                    />

                    {/* Affichage des valeurs - 2 encadrés côte à côte */}
                    <div className="grid grid-cols-2 gap-2 mt-2">
                      {/* Valeur sélectionnée */}
                      <div className="bg-white rounded-lg shadow-md border-2 border-gray-300 p-2 text-center">
                        <p className="text-xs text-gray-600 mb-0.5 font-medium">Valeur sélectionnée</p>
                        <p className="text-3xl font-bold text-gray-800">
                          {lastResult.guesses?.[0]?.guessValue || lastResult.guessValue || 10}
                        </p>
                      </div>

                      {/* Cible */}
                      <div className="bg-white rounded-lg shadow-md border-2 border-red-300 p-2 text-center">
                        <p className="text-xs text-red-600 mb-0.5 font-medium"> Cible</p>
                        <p className="text-3xl font-bold text-red-600">{lastResult.targetValue}</p>
                      </div>
                    </div>

                    {/* Score - Grand encadré */}
                    <div className={`mt-2 p-2 rounded-lg border-2 ${getZoneColor(lastResult.guesses?.[0]?.zone || lastResult.zone)}`}>
                      <div className="text-center">
                        <p className="text-xs font-semibold mb-1 uppercase tracking-wide">Score obtenu</p>
                        <p className="text-3xl font-bold mb-0.5">
                          {lastResult.guesses?.[0]?.points || lastResult.points || 0} pts
                        </p>
                        <p className="text-base font-semibold mb-0.5">
                          {getDistanceMessage(lastResult.guesses?.[0]?.distance || lastResult.distance || 0)}
                        </p>
                        <p className="text-xs opacity-75">
                          Distance: <strong>{lastResult.guesses?.[0]?.distance || lastResult.distance || 0}</strong>
                          {' '}•{' '}
                          Zone: <strong className="uppercase">{lastResult.guesses?.[0]?.zone || lastResult.zone || 'white'}</strong>
                        </p>
                      </div>
                    </div>
                  </>
                )}

                {/* Mode chacun pour soi avec plusieurs réponses */}
                {lastResult.guesses && lastResult.guesses.length > 1 && (
                  <div className="space-y-2">
                    {/* Afficher la cible */}
                    <div className="bg-red-50 rounded-lg border-2 border-red-300 p-2 text-center">
                      <p className="text-xs text-red-600 mb-0.5 font-medium"> Cible</p>
                      <p className="text-3xl font-bold text-red-600">{lastResult.targetValue}</p>
                    </div>

                    {/* Liste des résultats par joueur */}
                    <div className="space-y-1">
                      {lastResult.guesses.map((guess) => {
                        const player = currentRoom.players.find(p => p.id === guess.playerId);
                        return (
                          <div key={guess.playerId} className={`p-2 rounded-lg border-2 ${getZoneColor(guess.zone)}`}>
                            <div className="flex items-center justify-between">
                              <div>
                                <p className="text-sm font-semibold">{player?.name || 'Inconnu'}</p>
                                <p className="text-xs text-gray-600">
                                  Réponse: <strong>{guess.guessValue}</strong> • Distance: <strong>{guess.distance}</strong>
                                </p>
                              </div>
                              <div className="text-right">
                                <p className="text-2xl font-bold">{guess.points} pts</p>
                                <p className="text-xs uppercase font-semibold">{guess.zone}</p>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Progression : FFA parallèle a sa propre logique */}
                {isParallelCycleMode ? (
                  canAdvance ? (
                    <div className="mt-3 flex justify-center">
                      <motion.button
                        onClick={handleNextRound}
                        className="px-6 py-3 bg-gradient-to-r from-indigo-600 to-purple-600 text-white rounded-lg font-bold text-base hover:from-indigo-700 hover:to-purple-700 transition shadow-lg"
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                      >
                        {isLastMasterOfCycle
                          ? (isLastCycle ? '🏁 Voir les résultats' : '➡️ Cycle suivant')
                          : '➡️ Maître suivant'}
                      </motion.button>
                    </div>
                  ) : (
                    <div className="mt-3 text-center">
                      <p className="text-gray-600 text-xs">
                        Attendez que l'hôte passe au maître suivant...
                      </p>
                    </div>
                  )
                ) : currentRoom?.settings?.autoProgressRounds !== false ? (
                  <div className="mt-3 text-center">
                    {countdown !== null && (
                      <div className="bg-gradient-to-r from-blue-100 to-indigo-100 border-2 border-indigo-300 rounded-lg p-3">
                        <p className="text-sm text-indigo-800 mb-1">
                          ⏭️ Prochain tour dans...
                        </p>
                        <div className="flex items-center justify-center gap-2">
                          <div className="w-12 h-12 rounded-full bg-indigo-600 flex items-center justify-center animate-pulse">
                            <span className="text-2xl font-bold text-white">{countdown}</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    {/* Boutons suivant (hôte uniquement en mode manuel) */}
                    {currentPlayer?.isHost && (
                      <div className="mt-3 flex gap-3 justify-center">
                        <motion.button
                          onClick={handleNextRoundSameCard}
                          className="flex-1 max-w-xs px-6 py-3 bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-lg font-bold text-base hover:from-purple-700 hover:to-pink-700 transition shadow-lg"
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                        >
                          🔄 Même thème
                        </motion.button>
                        <motion.button
                          onClick={handleNextRound}
                          className="flex-1 max-w-xs px-6 py-3 bg-gradient-to-r from-indigo-600 to-purple-600 text-white rounded-lg font-bold text-base hover:from-indigo-700 hover:to-purple-700 transition shadow-lg"
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                        >
                          ▶ Thème suivant
                        </motion.button>
                      </div>
                    )}

                    {!currentPlayer?.isHost && (
                      <div className="mt-3 text-center">
                        <p className="text-gray-600 text-xs">
                          Attendez que l'hôte passe au tour suivant...
                        </p>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Chat flottant (masqué en mode solo) */}
      {gameMode !== 'solo' && (
        <Chat socket={socket} roomCode={currentRoom.code} playerName={playerName} />
      )}
    </div>
  );
}

export default GamePlay;
