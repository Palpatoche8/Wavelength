/**
 * Gestionnaire de parties pour WaveLength
 * Gère la création, la gestion et la suppression des rooms
 */

import { createShuffledDeck } from './cards.js';
import timerManager from './timerManager.js';
import customCardsManager from './customCardsManager.js';

class GameManager {
  constructor() {
    // Map des rooms actives : { roomCode: { players: [], createdAt: Date, game: {...}, settings: {...} } }
    this.rooms = new Map();
  }

  /**
   * Génère un code unique de 4 lettres majuscules
   * @returns {string} Code de room (ex: "ABCD")
   */
  generateRoomCode() {
    const chars = 'ABCDEFGHIJKLMNPQRSTUVWXYZ';
    let code = '';

    // Génère un code et vérifie qu'il n'existe pas déjà
    do {
      code = '';
      for (let i = 0; i < 4; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
      }
    } while (this.rooms.has(code));

    return code;
  }

  /**
   * Crée une nouvelle room
   * @param {string} playerId - ID du joueur créateur
   * @param {string} playerName - Nom du joueur créateur
   * @returns {Object} Informations sur la room créée
   */
  createRoom(playerId, playerName) {
    const roomCode = this.generateRoomCode();

    this.rooms.set(roomCode, {
      code: roomCode,
      players: [{
        id: playerId,
        name: playerName,
        isHost: true,
        joinedAt: new Date(),
        score: 0,
        team: null, // 'blue' ou 'red' en mode teams
        disconnected: false,
        disconnectedAt: null
      }],
      createdAt: new Date(),
      gameState: 'waiting', // waiting, playing, revealing, scoring, finished
      game: null, // Données de la partie en cours
      teams: {
        blue: { score: 0, players: [] },
        red: { score: 0, players: [] }
      },
      settings: {
        // Paramètres par défaut
        timerEnabled: false,
        psychicTimerDuration: 60, // Timer pour le maître (en secondes)
        playersTimerDuration: 60, // Timer pour les joueurs (en secondes)
        timerDuration: null, // DEPRECATED - garde pour compatibilité
        totalRounds: null, // null (= 2 * nb joueurs), 5, 10, 15
        difficulty: 'normal', // easy, normal, hard
        gameMode: 'ffa', // 'ffa' (chacun pour soi) ou 'teams' (par équipe)
        autoProgressRounds: false, // Progression automatique des tours après 6 secondes
        soundEnabled: true,
        animationsEnabled: true,
        customCardsEnabled: false,
        customCardIds: []
      }
    });

    console.log(`✅ Room créée: ${roomCode} par ${playerName}`);

    return {
      roomCode,
      room: this.rooms.get(roomCode)
    };
  }

  /**
   * Ajoute un joueur à une room existante
   * @param {string} roomCode - Code de la room
   * @param {string} playerId - ID du joueur
   * @param {string} playerName - Nom du joueur
   * @returns {Object|null} Room mise à jour ou null si erreur
   */
  joinRoom(roomCode, playerId, playerName) {
    const room = this.rooms.get(roomCode.toUpperCase());

    if (!room) {
      console.log(`❌ Room ${roomCode} introuvable`);
      return null;
    }

    // Vérifier si c'est une reconnexion (même nom, joueur déconnecté)
    const disconnectedPlayer = room.players.find(
      p => p.name === playerName && p.disconnected
    );

    if (disconnectedPlayer) {
      // Reconnexion : mettre à jour l'ID du socket et enlever le flag déconnecté
      console.log(`🔄 Reconnexion de ${playerName} dans ${roomCode}`);
      disconnectedPlayer.id = playerId;
      disconnectedPlayer.disconnected = false;
      disconnectedPlayer.disconnectedAt = null;
      return room;
    }

    // Vérifie si le joueur n'est pas déjà dans la room (même ID)
    const existingPlayer = room.players.find(p => p.id === playerId);
    if (existingPlayer) {
      console.log(`⚠️ Joueur ${playerName} déjà dans la room ${roomCode}`);
      return room;
    }

    // Vérifier si un joueur avec le même nom existe déjà (et n'est pas déconnecté)
    const sameNamePlayer = room.players.find(
      p => p.name === playerName && !p.disconnected
    );
    if (sameNamePlayer) {
      console.log(`❌ Un joueur avec le nom ${playerName} existe déjà dans ${roomCode}`);
      return null;
    }

    // Permettre de rejoindre une partie en cours (spectateur temporaire)
    // Le joueur pourra participer à partir du prochain round
    const canJoin = room.gameState === 'waiting' || room.gameState === 'playing' || room.gameState === 'revealing' || room.gameState === 'scoring' || room.gameState === 'collecting' || room.gameState === 'guessing';

    if (!canJoin) {
      console.log(`❌ ${playerName} ne peut pas rejoindre ${roomCode} : état invalide (${room.gameState})`);
      return null;
    }

    room.players.push({
      id: playerId,
      name: playerName,
      isHost: false,
      joinedAt: new Date(),
      score: 0,
      team: null, // 'blue' ou 'red' en mode teams
      disconnected: false,
      disconnectedAt: null
    });

    console.log(`✅ ${playerName} a rejoint la room ${roomCode} (état: ${room.gameState})`);

    return room;
  }

  /**
   * Retire un joueur d'une room
   * @param {string} roomCode - Code de la room
   * @param {string} playerId - ID du joueur
   * @returns {Object|null} Room mise à jour ou null si room supprimée
   */
  leaveRoom(roomCode, playerId) {
    const room = this.rooms.get(roomCode);

    if (!room) {
      return null;
    }

    // Retire le joueur de la liste
    room.players = room.players.filter(p => p.id !== playerId);

    // Si la room est vide, la supprimer et arrêter le timer
    if (room.players.length === 0) {
      timerManager.stopTimer(roomCode);
      this.rooms.delete(roomCode);
      console.log(`🗑️ Room ${roomCode} supprimée (vide)`);
      return null;
    }

    // Si l'hôte est parti, promouvoir le premier joueur
    const hasHost = room.players.some(p => p.isHost);
    if (!hasHost && room.players.length > 0) {
      room.players[0].isHost = true;
      console.log(`👑 ${room.players[0].name} est maintenant l'hôte de ${roomCode}`);
    }

    console.log(`👋 Joueur ${playerId} a quitté la room ${roomCode}`);

    return room;
  }

  /**
   * Marque un joueur comme déconnecté (grace period de 30s)
   * @param {string} roomCode - Code de la room
   * @param {string} playerId - ID du joueur
   * @returns {Object|null} Room mise à jour ou null si room supprimée
   */
  markPlayerDisconnected(roomCode, playerId) {
    const room = this.rooms.get(roomCode);

    if (!room) {
      return null;
    }

    const player = room.players.find(p => p.id === playerId);
    if (!player) {
      console.log(`⚠️ Joueur ${playerId} introuvable dans ${roomCode}`);
      return room;
    }

    // Marquer comme déconnecté
    player.disconnected = true;
    player.disconnectedAt = new Date();

    console.log(`⏳ ${player.name} marqué comme déconnecté dans ${roomCode} (30s pour se reconnecter)`);

    // Si l'hôte est déconnecté ET qu'il y a d'autres joueurs connectés, promouvoir un autre joueur
    if (player.isHost) {
      const connectedPlayers = room.players.filter(p => !p.disconnected);
      if (connectedPlayers.length > 0) {
        player.isHost = false;
        connectedPlayers[0].isHost = true;
        console.log(`👑 ${connectedPlayers[0].name} est maintenant l'hôte de ${roomCode} (temporaire)`);
      }
    }

    // Si c'est le maître (psychique) qui se déconnecte pendant une partie active,
    // réassigner le rôle à un autre joueur connecté pour ne pas bloquer la partie
    // Ne s'applique PAS en mode FFA parallèle (pas de concept de maître unique)
    const isParallelCycle = room.game && room.game.cycleMasters;
    const wasPsychic = !isParallelCycle && room.game && room.game.psychicId === playerId;
    if (wasPsychic && (room.gameState === 'playing' || room.gameState === 'revealing')) {
      // Trouver un autre joueur connecté (en mode teams, préférer un joueur de la même équipe)
      let candidatePlayers;
      if (room.settings.gameMode === 'teams' && player.team) {
        // Préférer un joueur de la même équipe
        candidatePlayers = room.players.filter(p => !p.disconnected && p.id !== playerId && p.team === player.team);
        // Si aucun dispo dans la même équipe, prendre n'importe qui
        if (candidatePlayers.length === 0) {
          candidatePlayers = room.players.filter(p => !p.disconnected && p.id !== playerId);
        }
      } else {
        candidatePlayers = room.players.filter(p => !p.disconnected && p.id !== playerId);
      }

      if (candidatePlayers.length > 0) {
        const newPsychic = candidatePlayers[0];
        room.game.psychicId = newPsychic.id;
        room.game.psychicIndex = room.players.findIndex(p => p.id === newPsychic.id);

        // Réinitialiser l'indice et les réponses car le nouveau maître doit recommencer
        room.game.clue = null;
        room.game.guesses = [];
        room.gameState = 'playing';

        console.log(`🧙 ${newPsychic.name} est maintenant le maître de ${roomCode} (ancien maître déconnecté)`);
      }
    }

    return room;
  }

  /**
   * Nettoie les joueurs déconnectés depuis plus de 30 secondes
   * @param {string} roomCode - Code de la room
   * @returns {Object|null} Room mise à jour ou null si room supprimée
   */
  cleanupDisconnectedPlayers(roomCode) {
    const room = this.rooms.get(roomCode);

    if (!room) {
      return null;
    }

    const now = new Date();
    const DISCONNECT_TIMEOUT = 30000; // 30 secondes

    // Filtrer les joueurs qui sont déconnectés depuis plus de 30s
    const playersToRemove = room.players.filter(p => {
      if (!p.disconnected || !p.disconnectedAt) return false;
      const disconnectDuration = now - new Date(p.disconnectedAt);
      return disconnectDuration >= DISCONNECT_TIMEOUT;
    });

    if (playersToRemove.length > 0) {
      playersToRemove.forEach(p => {
        console.log(`🗑️ Suppression de ${p.name} de ${roomCode} (déconnecté > 30s)`);
      });

      room.players = room.players.filter(p => !playersToRemove.includes(p));

      // Si la room est vide, la supprimer
      if (room.players.length === 0) {
        timerManager.stopTimer(roomCode);
        this.rooms.delete(roomCode);
        console.log(`🗑️ Room ${roomCode} supprimée (vide)`);
        return null;
      }

      // Si l'hôte a été supprimé, promouvoir le premier joueur connecté
      const hasHost = room.players.some(p => p.isHost);
      if (!hasHost && room.players.length > 0) {
        const connectedPlayers = room.players.filter(p => !p.disconnected);
        if (connectedPlayers.length > 0) {
          connectedPlayers[0].isHost = true;
          console.log(`👑 ${connectedPlayers[0].name} est maintenant l'hôte de ${roomCode}`);
        }
      }
    }

    return room;
  }

  /**
   * Assigne les joueurs aux équipes (bleu et rouge) en alternance
   * @param {string} roomCode - Code de la room
   */
  assignTeams(roomCode) {
    const room = this.rooms.get(roomCode);

    if (!room) return;

    // Réinitialiser les équipes
    room.teams.blue.players = [];
    room.teams.red.players = [];
    room.teams.blue.score = 0;
    room.teams.red.score = 0;

    // Assigner les joueurs en alternance
    room.players.forEach((player, index) => {
      const team = index % 2 === 0 ? 'blue' : 'red';
      player.team = team;
      room.teams[team].players.push(player.id);
    });

    console.log(`👥 Équipes assignées dans ${roomCode}:`);
    console.log(`   Bleu: ${room.teams.blue.players.length} joueurs`);
    console.log(`   Rouge: ${room.teams.red.players.length} joueurs`);
  }

  /**
   * Démarre une partie dans une room
   * @param {string} roomCode - Code de la room
   * @param {Object} settings - Paramètres optionnels de la partie
   * @returns {Object|null} Room mise à jour ou null si erreur
   */
  startGame(roomCode, settings = {}) {
    const room = this.rooms.get(roomCode);

    if (!room) {
      console.log(`❌ Room ${roomCode} introuvable`);
      return null;
    }

    // Fusionner les settings fournis avec les settings actuels de la room
    if (settings && Object.keys(settings).length > 0) {
      room.settings = { ...room.settings, ...settings };
    }

    // Mode solo : accepter 1 joueur minimum. Autres modes : 2 joueurs minimum.
    const minPlayers = room.settings.gameMode === 'solo' ? 1 : 2;
    if (room.players.length < minPlayers) {
      console.log(`❌ Pas assez de joueurs dans ${roomCode}`);
      return null;
    }

    // Si mode teams, assigner les équipes
    if (room.settings.gameMode === 'teams') {
      this.assignTeams(roomCode);
    }

    // Initialiser le deck (custom cards si activées)
    const customCards = room.settings.customCardsEnabled
      ? customCardsManager.getCards(roomCode)
      : [];
    const deck = createShuffledDeck(customCards, room.settings.customCardsEnabled && customCards.length > 0);

    const numPlayers = room.players.length;
    const chosenCycles = room.settings.totalRounds || 2;

    // Mode FFA : nouveau déroulé "cycle parallèle"
    // (teams et solo gardent l'ancien déroulé séquentiel pour ne rien casser)
    if (room.settings.gameMode === 'ffa' || !room.settings.gameMode) {
      return this._startParallelCycleGame(room, deck, chosenCycles);
    }

    return this._startSequentialGame(room, deck);
  }

  /**
   * Démarre une partie en mode "cycle parallèle" (FFA par défaut) :
   * tous les joueurs sont maîtres en parallèle, puis reveal séquentiel.
   * @private
   */
  _startParallelCycleGame(room, deck, totalCycles) {
    const roomCode = room.code;
    const numPlayers = room.players.length;
    const totalThemes = totalCycles * numPlayers;

    room.gameState = 'collecting';
    room.game = {
      deck,
      deckCursor: 0, // prochaine carte à piocher
      totalCycles,
      currentCycle: 1,
      totalRounds: totalThemes, // nb total de thèmes révélés dans la partie
      currentRound: 1, // thème en cours (mis à jour après chaque reveal)
      cycleMasters: [], // rempli ci-dessous
      currentMasterIndex: null, // en phase guessing, pointe sur le maître révélé actuellement
      startedAt: new Date(),
      timerEnabled: !!room.settings.timerEnabled
    };

    this._generateCycleMasters(room);

    console.log(`🎮 Partie FFA (cycle parallèle) créée dans ${roomCode}`);
    console.log(`   ${totalCycles} cycles × ${numPlayers} joueurs = ${totalThemes} thèmes`);
    console.log(`   Phase 'collecting' : chaque joueur a son thème et sa cible.`);

    return room;
  }

  /**
   * Prépare les masters du cycle courant : 1 carte + 1 cible par joueur.
   * @private
   */
  _generateCycleMasters(room) {
    const game = room.game;
    const numPlayers = room.players.length;

    const generateTargetValue = () => {
      const u1 = Math.random();
      const u2 = Math.random();
      const z0 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      let value = Math.round(10.5 + z0 * 5);
      return Math.max(1, Math.min(20, value));
    };

    // Ordre aléatoire pour le passage séquentiel pendant la phase guessing
    const order = [...Array(numPlayers).keys()].sort(() => Math.random() - 0.5);

    game.cycleMasters = order.map((playerIdx) => {
      const player = room.players[playerIdx];
      const cardIdx = game.deckCursor % game.deck.length;
      const card = game.deck[cardIdx];
      game.deckCursor++;
      return {
        playerId: player.id,
        playerName: player.name,
        card,
        targetValue: generateTargetValue(),
        clue: null,
        guesses: [], // {playerId, guessValue, points, zone, distance}
        scored: false,
        pointsWon: 0, // points gagnés par ce maître au reveal
      };
    });

    game.currentMasterIndex = null;
  }

  /**
   * Démarre une partie en mode séquentiel (solo/teams, ancien déroulé).
   * @private
   */
  _startSequentialGame(room, deck) {
    const roomCode = room.code;
    const numPlayers = room.players.length;
    const totalRounds = room.settings.totalRounds || (numPlayers * 2);

    let firstPsychicIndex;
    let firstPsychicId;

    if (room.settings.gameMode === 'teams') {
      const blueTeamPlayers = room.players.filter(p => p.team === 'blue');
      const randomBluePlayer = blueTeamPlayers[Math.floor(Math.random() * blueTeamPlayers.length)];
      firstPsychicId = randomBluePlayer.id;
      firstPsychicIndex = room.players.findIndex(p => p.id === firstPsychicId);
    } else {
      // solo
      firstPsychicIndex = 0;
      firstPsychicId = room.players[0].id;
    }

    const firstCard = deck[0];

    const generateTargetValue = () => {
      const u1 = Math.random();
      const u2 = Math.random();
      const z0 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      let value = Math.round(10.5 + z0 * 5);
      return Math.max(1, Math.min(20, value));
    };
    const firstTarget = generateTargetValue();

    room.gameState = 'playing';
    room.game = {
      deck,
      currentCardIndex: 0,
      currentCard: firstCard,
      targetValue: firstTarget,
      psychicIndex: firstPsychicIndex,
      psychicId: firstPsychicId,
      currentRound: 1,
      totalRounds,
      guesses: [],
      clue: null,
      startedAt: new Date(),
      roundStartTime: null,
      roundTimeLimit: room.settings.timerDuration,
      timerExpired: false,
      currentTeam: room.settings.gameMode === 'teams' ? 'blue' : null
    };

    console.log(`🎮 Partie ${room.settings.gameMode} créée dans ${roomCode} (mode séquentiel, ${totalRounds} thèmes)`);
    this.validateGameState(roomCode);

    return room;
  }

  /**
   * Le psychique (ou chaque joueur en mode cycle parallèle) donne un indice
   * @param {string} roomCode - Code de la room
   * @param {string} playerId - ID du joueur qui soumet
   * @param {string} clue - Indice donné
   * @returns {Object|null} Room mise à jour ou null si erreur
   */
  submitClue(roomCode, playerId, clue) {
    const room = this.rooms.get(roomCode);

    if (!room || !room.game) {
      return null;
    }

    // Mode FFA parallèle : chaque joueur soumet pour SON master pendant 'collecting'
    if (room.gameState === 'collecting') {
      const master = room.game.cycleMasters.find(m => m.playerId === playerId);
      if (!master) {
        console.log(`❌ ${playerId} n'a pas de master dans le cycle courant`);
        return null;
      }
      if (master.clue) {
        console.log(`⚠️ ${playerId} a déjà soumis son indice`);
        return room;
      }
      master.clue = clue.trim().slice(0, 100);
      console.log(`💡 Indice soumis par ${master.playerName} dans ${roomCode}: "${master.clue}"`);

      // Si tous les masters ont donné leur indice, passer en phase 'guessing'
      const allSubmitted = room.game.cycleMasters.every(m => m.clue);
      if (allSubmitted) {
        room.gameState = 'guessing';
        room.game.currentMasterIndex = 0;
        console.log(`➡️ Phase 'guessing' démarrée dans ${roomCode} (maître 1/${room.game.cycleMasters.length})`);
      }

      return room;
    }

    // Mode séquentiel (solo/teams) : ancien comportement
    if (room.game.psychicId !== playerId) {
      console.log(`❌ ${playerId} n'est pas le psychique`);
      return null;
    }

    room.game.clue = clue;
    console.log(`💡 Indice donné dans ${roomCode}: "${clue}"`);

    // Arrêter le timer du psychique et démarrer celui des joueurs
    if (room.settings.timerEnabled) {
      timerManager.stopTimer(roomCode);
      this.startRoundTimer(roomCode, 'players');
    }

    return room;
  }

  /**
   * Les joueurs soumettent leur réponse (valeur sur l'échelle 1-20)
   * @param {string} roomCode - Code de la room
   * @param {string} playerId - ID du joueur qui soumet
   * @param {number} value - Valeur de la réponse (1-20)
   * @returns {Object|null} Room mise à jour ou null si erreur
   */
  submitGuess(roomCode, playerId, value) {
    const room = this.rooms.get(roomCode);

    if (!room || !room.game) {
      return null;
    }

    // Mode FFA parallèle : les joueurs devinent pour le currentMaster pendant 'guessing'
    if (room.gameState === 'guessing') {
      const game = room.game;
      const currentMaster = game.cycleMasters[game.currentMasterIndex];
      if (!currentMaster) return null;

      // Le maître courant ne peut pas deviner sa propre cible
      if (playerId === currentMaster.playerId) {
        console.log(`❌ Le maître ne peut pas deviner sa propre cible`);
        return null;
      }

      const clampedValue = Math.max(1, Math.min(20, Math.round(value)));

      const existing = currentMaster.guesses.findIndex(g => g.playerId === playerId);
      if (existing >= 0) {
        currentMaster.guesses[existing].guessValue = clampedValue;
      } else {
        currentMaster.guesses.push({ playerId, guessValue: clampedValue });
      }
      console.log(`🎯 Guess ${clampedValue} de ${playerId} pour maître ${currentMaster.playerName}`);

      // Si tous les joueurs (sauf le maître courant) ont répondu → passer en revealing
      const expectedGuessers = room.players.filter(p => p.id !== currentMaster.playerId && !p.disconnected);
      const allAnswered = expectedGuessers.every(p => currentMaster.guesses.some(g => g.playerId === p.id));

      if (allAnswered) {
        room.gameState = 'revealing';
        console.log(`✅ Tous les joueurs ont répondu, reveal du maître ${currentMaster.playerName}`);
      }

      return room;
    }

    // Mode séquentiel (solo/teams) : ancien comportement
    if (room.gameState !== 'playing') {
      return null;
    }

    if (playerId === room.game.psychicId) {
      console.log(`❌ Le psychique ne peut pas soumettre de réponse`);
      return null;
    }

    if (room.settings.gameMode === 'teams') {
      const player = room.players.find(p => p.id === playerId);
      if (!player || player.team !== room.game.currentTeam) {
        console.log(`❌ ${playerId} n'est pas dans l'équipe qui joue (${room.game.currentTeam})`);
        return null;
      }
    }

    const clampedValue = Math.max(1, Math.min(20, Math.round(value)));

    const existingGuessIndex = room.game.guesses.findIndex(g => g.playerId === playerId);
    if (existingGuessIndex >= 0) {
      room.game.guesses[existingGuessIndex].guessValue = clampedValue;
      console.log(`🎯 Réponse mise à jour dans ${roomCode}: ${clampedValue} par ${playerId}`);
    } else {
      room.game.guesses.push({ playerId, guessValue: clampedValue });
      console.log(`🎯 Réponse soumise dans ${roomCode}: ${clampedValue} par ${playerId}`);
    }

    if (room.settings.gameMode !== 'teams') {
      const nonPsychicPlayers = room.players.filter(p => p.id !== room.game.psychicId);
      const allAnswered = nonPsychicPlayers.every(p =>
        room.game.guesses.some(g => g.playerId === p.id)
      );

      if (allAnswered) {
        room.gameState = 'revealing';
        console.log(`✅ Tous les joueurs ont répondu, révélation !`);
      }
    } else {
      room.gameState = 'revealing';
    }

    return room;
  }

  /**
   * Calcule le score selon la distance entre la réponse et la cible
   * @param {number} targetValue - Valeur cible (1-20)
   * @param {number} guessValue - Valeur de la réponse (1-20)
   * @param {string} difficulty - Difficulté (easy, normal, hard)
   * @returns {Object} Score et zone
   */
  calculateScore(targetValue, guessValue, difficulty = 'normal') {
    const distance = Math.abs(targetValue - guessValue);

    let points = 0;
    let zone = 'white';

    // Ajuster les seuils selon la difficulté
    let greenThreshold, yellowThreshold, orangeThreshold;

    switch (difficulty) {
      case 'easy':
        // Plus tolérant
        greenThreshold = 1;  // 0-1
        yellowThreshold = 3; // 2-3
        orangeThreshold = 5; // 4-5
        break;
      case 'hard':
        // Plus strict
        greenThreshold = 0;  // 0 uniquement
        yellowThreshold = 1; // 1 uniquement
        orangeThreshold = 2; // 2 uniquement
        break;
      case 'normal':
      default:
        // Standard
        greenThreshold = 0;  // 0
        yellowThreshold = 1; // 1
        orangeThreshold = 2; // 2
        break;
    }

    if (distance <= greenThreshold) {
      points = 4;
      zone = 'green';
    } else if (distance <= yellowThreshold) {
      points = 3;
      zone = 'yellow';
    } else if (distance <= orangeThreshold) {
      points = 2;
      zone = 'orange';
    }
    // distance > orangeThreshold : 0 point, zone white

    return { points, zone, distance };
  }

  /**
   * Révèle le résultat et calcule les scores
   * @param {string} roomCode - Code de la room
   * @returns {Object|null} Résultat avec scores
   */
  revealResult(roomCode) {
    const room = this.rooms.get(roomCode);

    if (!room || !room.game || room.gameState !== 'revealing') {
      return null;
    }

    // Arrêter le timer du round en cours
    timerManager.stopTimer(roomCode);

    const difficulty = room.settings?.difficulty || 'normal';

    // Mode FFA parallèle : reveal pour le currentMaster
    if (room.game.cycleMasters) {
      const game = room.game;
      const master = game.cycleMasters[game.currentMasterIndex];
      if (!master) return null;

      const targetValue = master.targetValue;

      // Calculer scores pour chaque guess
      const results = master.guesses.map(g => {
        const scored = this.calculateScore(targetValue, g.guessValue, difficulty);
        return { ...g, ...scored };
      });

      console.log(`📊 Reveal maître ${master.playerName} dans ${roomCode} (cible ${targetValue}):`);

      let totalForMaster = 0;
      let guessersCount = 0;
      results.forEach(r => {
        const player = room.players.find(p => p.id === r.playerId);
        if (player) {
          player.score += r.points;
          totalForMaster += r.points;
          guessersCount++;
          console.log(`   ${player.name}: ${r.guessValue} → ${r.points} pts`);
        }
      });

      // Le maître gagne la moyenne (si >2 joueurs, comme avant)
      if (guessersCount > 0 && room.players.length > 2) {
        const masterPoints = Math.ceil(totalForMaster / guessersCount);
        master.pointsWon = masterPoints;
        const masterPlayer = room.players.find(p => p.id === master.playerId);
        if (masterPlayer) {
          masterPlayer.score += masterPoints;
          console.log(`   ${master.playerName} (Maître) +${masterPoints} pts (moyenne)`);
        }
      }

      master.guesses = results;
      master.scored = true;
      room.gameState = 'scoring';

      return {
        room,
        result: { targetValue, guesses: results, master }
      };
    }

    // Mode séquentiel (solo/teams) : ancien comportement
    const { targetValue, guesses } = room.game;

    // Gestion des points selon le mode de jeu
    if (room.settings.gameMode === 'teams') {
      // Mode par équipe : un seul joueur répond par tour
      const teamGuess = guesses[0];
      if (!teamGuess) {
        console.log(`   Timeout : aucune réponse soumise`);
        room.gameState = 'scoring';
        room.game.lastResult = { points: 0, zone: 'white', distance: 0, guesses: [] };
        return { room, result: { points: 0, zone: 'white', distance: 0, targetValue, guesses: [] } };
      }

      const result = this.calculateScore(targetValue, teamGuess.guessValue, difficulty);
      const currentTeam = room.game.currentTeam;
      room.teams[currentTeam].score += result.points;

      console.log(`📊 Résultat dans ${roomCode} (Teams):`);
      console.log(`   Équipe ${currentTeam} gagne ${result.points} points`);

      room.gameState = 'scoring';
      room.game.lastResult = {
        ...result,
        targetValue,
        guesses: [{ ...teamGuess, ...result }]
      };

      return {
        room,
        result: { ...result, targetValue, guesses: [{ ...teamGuess, ...result }] }
      };
    } else {
      // Mode chacun pour soi : chaque joueur a sa propre réponse
      const psychicId = room.game.psychicId;
      const totalPlayers = room.players.length;

      if (guesses.length === 0) {
        console.log(`   Timeout : aucun joueur n'a soumis de réponse, aucun point distribué`);
        room.gameState = 'scoring';
        room.game.lastResult = { points: 0, zone: 'white', distance: 0, targetValue, guesses: [] };
        return { room, result: { points: 0, zone: 'white', distance: 0, targetValue, guesses: [] } };
      }

      // Calculer les résultats pour chaque joueur
      const results = guesses.map(guess => {
        const playerResult = this.calculateScore(targetValue, guess.guessValue, difficulty);
        return {
          ...guess,
          ...playerResult
        };
      });

      console.log(`📊 Résultat dans ${roomCode} (Chacun pour soi):`);
      console.log(`   Cible: ${targetValue}`);

      // Distribuer les points à chaque joueur
      let totalPointsForPsychic = 0;
      let playersCount = 0;

      results.forEach(result => {
        const player = room.players.find(p => p.id === result.playerId);
        if (player) {
          player.score += result.points;
          totalPointsForPsychic += result.points;
          playersCount++;
          console.log(`   ${player.name}: ${result.guessValue} → ${result.points} pts (distance: ${result.distance})`);
        }
      });

      // Le maître gagne la moyenne arrondie au supérieur
      if (playersCount > 0 && totalPlayers > 2) {
        const psychicPoints = Math.ceil(totalPointsForPsychic / playersCount);
        const psychic = room.players.find(p => p.id === psychicId);
        if (psychic) {
          psychic.score += psychicPoints;
          console.log(`   ${psychic.name} (Maître) gagne ${psychicPoints} pts (moyenne)`);
        }
      }

      room.gameState = 'scoring';
      room.game.lastResult = {
        targetValue,
        guesses: results
      };

      return {
        room,
        result: {
          targetValue,
          guesses: results
        }
      };
    }
  }

  /**
   * Passe au tour suivant
   * - Mode FFA parallèle : au maître suivant du cycle, ou au prochain cycle, ou fin de partie
   * - Mode séquentiel (solo/teams) : ancien comportement
   * @param {string} roomCode - Code de la room
   * @returns {Object|null} Room mise à jour
   */
  nextRound(roomCode) {
    const room = this.rooms.get(roomCode);

    if (!room || !room.game) {
      return null;
    }

    if (room.game.isTransitioning) {
      console.log(`⚠️ Transition déjà en cours pour ${roomCode}`);
      return room;
    }

    room.game.isTransitioning = true;

    // Mode FFA parallèle : nextMaster ou nextCycle
    if (room.game.cycleMasters) {
      const game = room.game;
      timerManager.stopTimer(roomCode);

      // Incrémenter le compteur global de thèmes
      game.currentRound = Math.min(game.totalRounds, (game.currentRound || 0) + 1);

      // Y a-t-il un maître suivant dans le cycle ?
      if (game.currentMasterIndex !== null && game.currentMasterIndex + 1 < game.cycleMasters.length) {
        game.currentMasterIndex++;
        room.gameState = 'guessing';
        console.log(`➡️ Maître suivant dans ${roomCode}: ${game.cycleMasters[game.currentMasterIndex].playerName} (${game.currentMasterIndex + 1}/${game.cycleMasters.length})`);
        game.isTransitioning = false;
        return room;
      }

      // Fin du cycle : démarrer le suivant ou terminer la partie
      if (game.currentCycle < game.totalCycles) {
        game.currentCycle++;
        this._generateCycleMasters(room);
        room.gameState = 'collecting';
        console.log(`🔁 Nouveau cycle ${game.currentCycle}/${game.totalCycles} dans ${roomCode} (phase collecting)`);
        game.isTransitioning = false;
        return room;
      }

      // Fin de la partie
      room.gameState = 'finished';
      console.log(`🏁 Partie terminée dans ${roomCode}`);
      game.isTransitioning = false;
      return room;
    }

    // Mode séquentiel (solo/teams)
    const game = room.game;

    // Arrêter le timer du round précédent
    timerManager.stopTimer(roomCode);

    // Incrémenter le round (0 -> 1 pour le premier round)
    game.currentRound++;

    // Vérifier si la partie est terminée
    if (game.currentRound > game.totalRounds) {
      room.gameState = 'finished';
      console.log(`🏁 Partie terminée dans ${roomCode}`);
      return room;
    }

    // Choisir le psychique
    if (room.settings.gameMode === 'teams') {
      // Mode par équipe : alterner l'équipe qui joue (sauf au premier round)
      if (game.currentRound > 1) {
        game.currentTeam = game.currentTeam === 'blue' ? 'red' : 'blue';
      }
      // Au premier round, currentTeam est déjà défini à 'blue' dans startGame

      // Choisir un psychique de l'équipe qui joue
      const teamPlayers = room.players.filter(p => p.team === game.currentTeam);
      const randomTeamPlayerIndex = Math.floor(Math.random() * teamPlayers.length);
      const psychic = teamPlayers[randomTeamPlayerIndex];

      game.psychicId = psychic.id;
      game.psychicIndex = room.players.findIndex(p => p.id === psychic.id);

      console.log(`   Équipe ${game.currentTeam} joue`);
    } else if (room.settings.gameMode === 'solo') {
      // Mode solo : garder le même psychique (le seul joueur)
      game.psychicIndex = 0;
      game.psychicId = room.players[0].id;
    } else {
      // Mode FFA/whosaid : suivre l'ordre précalculé (psychicOrder), par cycles
      // Avancer dans l'ordre. Si on dépasse, on commence un nouveau cycle avec le même ordre.
      game.psychicCycleIndex = (game.psychicCycleIndex || 0) + 1;
      if (game.psychicCycleIndex >= room.players.length) {
        game.psychicCycleIndex = 0;
        game.currentCycle = (game.currentCycle || 1) + 1;
        console.log(`🔁 Nouveau cycle ${game.currentCycle}/${game.totalCycles} dans ${roomCode}`);
      }
      // Si l'ordre précalculé n'existe pas (ancienne partie), le reconstruire
      if (!game.psychicOrder || game.psychicOrder.length !== room.players.length) {
        game.psychicOrder = [...Array(room.players.length).keys()].sort(() => Math.random() - 0.5);
      }
      game.psychicIndex = game.psychicOrder[game.psychicCycleIndex];
      game.psychicId = room.players[game.psychicIndex].id;
    }

    // Tirer une nouvelle carte
    game.currentCardIndex = (game.currentCardIndex + 1) % game.deck.length;
    game.currentCard = game.deck[game.currentCardIndex];

    // Nouvelle cible aléatoire (1-20) avec distribution gaussienne
    const generateTargetValue = () => {
      const u1 = Math.random();
      const u2 = Math.random();
      const z0 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      let value = Math.round(10.5 + z0 * 5);
      return Math.max(1, Math.min(20, value));
    };
    game.targetValue = generateTargetValue();

    // Réinitialiser l'état du tour
    game.guesses = [];
    game.clue = null;
    game.lastResult = null;
    game.timerExpired = false;

    room.gameState = 'playing';

    console.log(`▶️ Tour ${game.currentRound}/${game.totalRounds} dans ${roomCode}`);
    console.log(`   Psychique: ${room.players[game.psychicIndex].name}`);
    console.log(`   Carte: ${game.currentCard.left} ↔ ${game.currentCard.right}`);

    // Démarrer le timer du psychique pour le nouveau round si activé
    if (room.settings.timerEnabled) {
      this.startRoundTimer(roomCode, 'psychic');
    }

    room.game.isTransitioning = false;

    // Valider la cohérence du jeu (debug)
    this.validateGameState(roomCode);

    return room;
  }

  /**
   * Le maître change la carte/thème actuelle sans changer de tour
   * Uniquement possible avant d'avoir donné un indice
   * @param {string} roomCode - Code de la room
   * @param {string} playerId - ID du joueur qui demande le changement
   * @returns {Object|null} Room mise à jour ou null si erreur
   */
  refreshCurrentCard(roomCode, playerId) {
    const room = this.rooms.get(roomCode);

    if (!room || !room.game) {
      return null;
    }

    // Mode FFA parallèle : chaque joueur peut changer SON thème tant qu'il n'a pas soumis son indice
    if (room.game.cycleMasters) {
      if (room.gameState !== 'collecting') {
        console.log(`❌ Changement de carte impossible en phase ${room.gameState}`);
        return null;
      }
      const master = room.game.cycleMasters.find(m => m.playerId === playerId);
      if (!master) {
        console.log(`❌ ${playerId} n'a pas de master`);
        return null;
      }
      if (master.clue) {
        console.log(`❌ ${master.playerName} a déjà soumis son indice`);
        return null;
      }
      // Piocher une nouvelle carte du deck
      const nextIdx = room.game.deckCursor % room.game.deck.length;
      master.card = room.game.deck[nextIdx];
      room.game.deckCursor++;
      console.log(`🔀 Carte changée pour ${master.playerName}: ${master.card.left} ↔ ${master.card.right}`);
      return room;
    }

    // Mode séquentiel (solo/teams) : ancien comportement
    if (room.game.psychicId !== playerId) {
      console.log(`❌ ${playerId} n'est pas le maître, ne peut pas changer la carte`);
      return null;
    }

    if (room.game.clue) {
      console.log(`❌ L'indice a déjà été donné, impossible de changer la carte`);
      return null;
    }

    room.game.currentCardIndex = (room.game.currentCardIndex + 1) % room.game.deck.length;
    room.game.currentCard = room.game.deck[room.game.currentCardIndex];

    console.log(`🔀 Carte changée dans ${roomCode}: ${room.game.currentCard.left} ↔ ${room.game.currentCard.right}`);

    return room;
  }

  /**
   * Passe au tour suivant avec le même thème/carte
   * @param {string} roomCode - Code de la room
   * @returns {Object|null} Room mise à jour
   */
  nextRoundSameCard(roomCode) {
    const room = this.rooms.get(roomCode);

    if (!room || !room.game) {
      return null;
    }

    if (room.game.isTransitioning) {
      console.log(`⚠️ Transition déjà en cours pour ${roomCode}`);
      return room;
    }

    room.game.isTransitioning = true;

    const game = room.game;

    // Arrêter le timer du round précédent
    timerManager.stopTimer(roomCode);

    // Incrémenter le round
    game.currentRound++;

    // Vérifier si la partie est terminée
    if (game.currentRound > game.totalRounds) {
      room.gameState = 'finished';
      console.log(`🏁 Partie terminée dans ${roomCode}`);
      return room;
    }

    // Choisir le prochain psychique
    if (room.settings.gameMode === 'teams') {
      // Mode par équipe : alterner l'équipe qui joue
      if (game.currentRound > 1) {
        game.currentTeam = game.currentTeam === 'blue' ? 'red' : 'blue';
      }

      // Choisir un psychique de l'équipe qui joue
      const teamPlayers = room.players.filter(p => p.team === game.currentTeam);
      const randomTeamPlayerIndex = Math.floor(Math.random() * teamPlayers.length);
      const psychic = teamPlayers[randomTeamPlayerIndex];

      game.psychicId = psychic.id;
      game.psychicIndex = room.players.findIndex(p => p.id === psychic.id);

      console.log(`   Équipe ${game.currentTeam} joue`);
    } else if (room.settings.gameMode === 'solo') {
      // Mode solo : garder le même psychique
      game.psychicIndex = 0;
      game.psychicId = room.players[0].id;
    } else {
      // Mode FFA/whosaid : suivre l'ordre des cycles
      game.psychicCycleIndex = (game.psychicCycleIndex || 0) + 1;
      if (game.psychicCycleIndex >= room.players.length) {
        game.psychicCycleIndex = 0;
        game.currentCycle = (game.currentCycle || 1) + 1;
        console.log(`🔁 Nouveau cycle ${game.currentCycle}/${game.totalCycles} dans ${roomCode}`);
      }
      if (!game.psychicOrder || game.psychicOrder.length !== room.players.length) {
        game.psychicOrder = [...Array(room.players.length).keys()].sort(() => Math.random() - 0.5);
      }
      game.psychicIndex = game.psychicOrder[game.psychicCycleIndex];
      game.psychicId = room.players[game.psychicIndex].id;
    }

    // GARDER LA MÊME CARTE (pas d'incrémentation de currentCardIndex)
    // game.currentCard reste inchangé

    // Nouvelle cible aléatoire (1-20) avec distribution gaussienne
    const generateTargetValue = () => {
      const u1 = Math.random();
      const u2 = Math.random();
      const z0 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      let value = Math.round(10.5 + z0 * 5);
      return Math.max(1, Math.min(20, value));
    };
    game.targetValue = generateTargetValue();

    // Réinitialiser l'état du tour
    game.guesses = [];
    game.clue = null;
    game.lastResult = null;
    game.timerExpired = false;

    room.gameState = 'playing';

    console.log(`▶️ Tour ${game.currentRound}/${game.totalRounds} dans ${roomCode} (MÊME THÈME)`);
    console.log(`   Psychique: ${room.players[game.psychicIndex].name}`);
    console.log(`   Carte: ${game.currentCard.left} ↔ ${game.currentCard.right}`);

    // Démarrer le timer du psychique pour le nouveau round si activé
    if (room.settings.timerEnabled) {
      this.startRoundTimer(roomCode, 'psychic');
    }

    room.game.isTransitioning = false;

    // Valider la cohérence du jeu (debug)
    this.validateGameState(roomCode);

    return room;
  }

  /**
   * Réinitialise une partie pour rejouer
   * @param {string} roomCode - Code de la room
   * @returns {Object|null} Room réinitialisée
   */
  resetGame(roomCode) {
    const room = this.rooms.get(roomCode);

    if (!room) {
      return null;
    }

    // Arrêter le timer en cours
    timerManager.stopTimer(roomCode);

    // Réinitialiser les scores des joueurs
    room.players.forEach(player => {
      player.score = 0;
    });

    // Réinitialiser les scores des équipes
    if (room.teams) {
      room.teams.blue.score = 0;
      room.teams.red.score = 0;
    }

    // Réinitialiser l'état du jeu
    room.gameState = 'waiting';
    room.game = null;

    console.log(`🔄 Partie réinitialisée dans ${roomCode}`);

    return room;
  }

  /**
   * Valide la cohérence de l'état du jeu (debug & synchronisation)
   * @param {string} roomCode - Code de la room
   * @returns {Object} Résultat de la validation avec warnings
   */
  validateGameState(roomCode) {
    const room = this.rooms.get(roomCode);
    const warnings = [];

    if (!room) {
      return { valid: false, warnings: ['Room introuvable'] };
    }

    if (!room.game || room.gameState !== 'playing') {
      return { valid: true, warnings: [] }; // Pas de jeu en cours, pas besoin de valider
    }

    const game = room.game;

    // Vérifier qu'il y a UN SEUL maître
    if (!game.psychicId) {
      warnings.push('⚠️ CRITIQUE: Aucun maître défini');
    } else {
      const psychic = room.players.find(p => p.id === game.psychicId);
      if (!psychic) {
        warnings.push(`⚠️ CRITIQUE: Le maître ${game.psychicId} n'existe pas dans la liste des joueurs`);
      }

      // Vérifier que psychicIndex correspond à psychicId
      if (game.psychicIndex !== null) {
        const playerAtIndex = room.players[game.psychicIndex];
        if (!playerAtIndex || playerAtIndex.id !== game.psychicId) {
          warnings.push(`⚠️ Incohérence: psychicIndex (${game.psychicIndex}) ne correspond pas à psychicId (${game.psychicId})`);
        }
      }
    }

    // Vérifier qu'il y a une carte actuelle
    if (!game.currentCard) {
      warnings.push('⚠️ Aucune carte définie pour le round actuel');
    }

    // Vérifier qu'il y a une cible
    if (game.targetValue === null || game.targetValue === undefined) {
      warnings.push('⚠️ CRITIQUE: Aucune valeur cible définie');
    } else if (game.targetValue < 1 || game.targetValue > 20) {
      warnings.push(`⚠️ Valeur cible invalide: ${game.targetValue} (doit être entre 1 et 20)`);
    }

    // Vérifier le numéro de round
    if (game.currentRound < 1) {
      warnings.push(`⚠️ Numéro de round invalide: ${game.currentRound} (doit être >= 1)`);
    }
    if (game.currentRound > game.totalRounds) {
      warnings.push(`⚠️ Round actuel (${game.currentRound}) dépasse le total (${game.totalRounds})`);
    }

    // Logger les warnings
    if (warnings.length > 0) {
      console.log(`\n🔍 Validation de ${roomCode} - Round ${game.currentRound}:`);
      warnings.forEach(w => console.log(`   ${w}`));
      console.log(`   Maître: ${game.psychicId} (index: ${game.psychicIndex})`);
      console.log(`   Carte: ${game.currentCard?.left} ↔ ${game.currentCard?.right}`);
      console.log(`   Cible: ${game.targetValue}`);
    }

    return {
      valid: warnings.filter(w => w.includes('CRITIQUE')).length === 0,
      warnings
    };
  }

  /**
   * Récupère les informations d'une room
   * @param {string} roomCode - Code de la room
   * @returns {Object|null} Room ou null si introuvable
   */
  getRoom(roomCode) {
    return this.rooms.get(roomCode.toUpperCase()) || null;
  }

  /**
   * Récupère toutes les rooms actives (pour debug)
   * @returns {Array} Liste des rooms
   */
  getAllRooms() {
    return Array.from(this.rooms.values());
  }

  /**
   * Compte le nombre de rooms actives
   * @returns {number} Nombre de rooms
   */
  getRoomCount() {
    return this.rooms.size;
  }

  /**
   * Démarre le timer pour un round
   * @param {string} roomCode - Code de la room
   * @param {string} timerType - Type de timer : 'psychic' ou 'players'
   * @param {Function} onTick - Callback optionnel appelé chaque seconde
   * @param {Function} onExpireCallback - Callback optionnel appelé en plus de handleTimerExpire
   */
  startRoundTimer(roomCode, timerType = 'psychic', onTick = null, onExpireCallback = null) {
    const room = this.rooms.get(roomCode);

    if (!room || !room.game || !room.settings.timerEnabled) {
      return;
    }

    // Déterminer la durée selon le type de timer
    let duration;
    if (timerType === 'psychic') {
      duration = room.settings.psychicTimerDuration || room.settings.timerDuration || 60;
    } else {
      duration = room.settings.playersTimerDuration || room.settings.timerDuration || 60;
    }

    if (!duration) return;

    room.game.roundStartTime = new Date();
    room.game.timerExpired = false;
    room.game.currentTimerType = timerType; // Stocker le type de timer actif

    // Callback d'expiration : forcer la soumission ou passer au round suivant
    const onExpire = () => {
      this.handleTimerExpire(roomCode);

      // Appeler le callback custom si fourni (pour émettre socket event)
      if (onExpireCallback) {
        onExpireCallback(roomCode);
      }
    };

    console.log(`⏱️ Démarrage timer ${timerType} pour ${roomCode}: ${duration}s`);
    timerManager.startTimer(roomCode, duration, onExpire, onTick);
  }

  /**
   * Gère l'expiration du timer d'un round
   * @param {string} roomCode - Code de la room
   */
  handleTimerExpire(roomCode) {
    const room = this.rooms.get(roomCode);

    if (!room || !room.game) {
      return;
    }

    console.log(`⏰ Timer expiré pour ${roomCode} - Round ${room.game.currentRound}`);

    room.game.timerExpired = true;

    // Si on est en attente de réponses, passer à la révélation
    // Les joueurs qui n'ont pas répondu n'auront pas de points
    if (room.gameState === 'playing' && room.game.clue) {
      console.log(`   → Révélation automatique (timeout)`);
      room.gameState = 'revealing';
    }
    // Si le maître n'a pas encore donné d'indice, passer directement au prochain tour
    else if (room.gameState === 'playing' && !room.game.clue) {
      console.log(`   → Pas d'indice donné, passage au prochain tour`);
      // On passe directement au prochain tour
      this.nextRound(roomCode);
    }
  }

  /**
   * Met à jour les paramètres d'une room
   * @param {string} roomCode - Code de la room
   * @param {Object} newSettings - Nouveaux paramètres
   * @returns {Object|null} Room mise à jour
   */
  updateSettings(roomCode, newSettings) {
    const room = this.rooms.get(roomCode);

    if (!room) {
      return null;
    }

    // Fusionner les nouveaux settings
    room.settings = { ...room.settings, ...newSettings };

    console.log(`⚙️ Settings mis à jour pour ${roomCode}:`, newSettings);

    return room;
  }

  /**
   * Récupère le temps restant pour le round actuel
   * @param {string} roomCode - Code de la room
   * @returns {number} Temps restant en secondes
   */
  getRemainingTime(roomCode) {
    return timerManager.getRemainingTime(roomCode);
  }

  /**
   * Retourne une version sanitisée de la room pour un joueur spécifique.
   * Masque les infos sensibles (targetValue, guesses des autres) sauf pendant le reveal.
   * @param {string} roomCode - Code de la room
   * @param {string} forPlayerId - ID du joueur destinataire (null = public, aucun détail)
   * @returns {Object|null} Room sanitisée
   */
  getSanitizedRoom(roomCode, forPlayerId = null) {
    const room = this.rooms.get(roomCode);
    if (!room) return null;

    // Clone superficiel pour ne pas muter l'état interne
    const safeRoom = { ...room };

    if (!room.game) {
      return safeRoom;
    }

    const game = { ...room.game };
    const isRevealOrFinished = room.gameState === 'revealing' || room.gameState === 'scoring' || room.gameState === 'finished';

    // === Mode FFA parallèle : sanitize cycleMasters ===
    if (game.cycleMasters) {
      const currentIdx = game.currentMasterIndex;
      game.cycleMasters = game.cycleMasters.map((m, idx) => {
        const isMe = m.playerId === forPlayerId;
        const isCurrent = idx === currentIdx;
        const isAfterCurrent = currentIdx !== null && idx > currentIdx;

        // 1) Maîtres déjà scorés (révélés) : tout visible
        if (m.scored) {
          return m;
        }

        // 2) Soi-même : on voit TOUT de son propre master (sauf guesses, qui sont secrètes jusqu'au reveal)
        if (isMe) {
          const safeGuesses = (m.guesses || []).map(g => (
            g.playerId === forPlayerId
              ? g
              : { playerId: g.playerId, hasAnswered: true }
          ));
          return { ...m, guesses: safeGuesses };
        }

        // 3) Maître courant en phase guessing : card + clue visibles, target cachée, guesses anonymisées
        if (isCurrent && room.gameState === 'guessing') {
          const safeGuesses = (m.guesses || []).map(g => (
            g.playerId === forPlayerId
              ? g
              : { playerId: g.playerId, hasAnswered: true }
          ));
          return {
            playerId: m.playerId,
            playerName: m.playerName,
            card: m.card,
            clue: m.clue,
            targetValue: null,
            guesses: safeGuesses,
            scored: false,
            pointsWon: 0
          };
        }

        // 4) Maîtres pas encore passés : masquer card/clue/target/guesses (pour éviter spoiler)
        if (isAfterCurrent || currentIdx === null) {
          return {
            playerId: m.playerId,
            playerName: m.playerName,
            card: null,
            clue: m.clue ? '…' : null, // on indique juste "a soumis" sans texte
            hasClueSubmitted: !!m.clue,
            targetValue: null,
            guesses: [],
            scored: false,
            pointsWon: 0
          };
        }

        // Fallback
        return m;
      });

      delete game.deck;
      safeRoom.game = game;
      return safeRoom;
    }

    // === Mode séquentiel (solo/teams) : logique existante ===
    const isPsychic = forPlayerId && game.psychicId === forPlayerId;

    // Masquer la target sauf pour le maître ou pendant le reveal
    if (!isPsychic && !isRevealOrFinished) {
      game.targetValue = null;
    }

    // Masquer les guesses des autres joueurs tant qu'on n'est pas en reveal
    if (!isRevealOrFinished) {
      game.guesses = (game.guesses || []).map(g => {
        if (g.playerId === forPlayerId) {
          return g;
        }
        return { playerId: g.playerId, hasAnswered: true };
      });
    }

    delete game.deck;

    safeRoom.game = game;
    return safeRoom;
  }

  /**
   * Diffuse `room-updated` sanitisé à chaque joueur de la room via la connexion io.
   * @param {Object} io - Instance Socket.IO
   * @param {string} roomCode - Code de la room
   * @param {string} [eventName='room-updated'] - Nom de l'event à émettre
   * @param {Object} [extraPayload={}] - Données additionnelles à inclure dans la payload
   */
  emitSanitizedRoom(io, roomCode, eventName = 'room-updated', extraPayload = {}) {
    const room = this.rooms.get(roomCode);
    if (!room) return;

    room.players.forEach(player => {
      if (player.disconnected) return;
      const socket = io.sockets.sockets.get(player.id);
      if (!socket) return;

      const sanitized = this.getSanitizedRoom(roomCode, player.id);
      // 'room-updated' historique = payload = room directement (compat frontend).
      // Les autres events = payload wrappée {room, ...extraPayload} comme avant.
      if (eventName === 'room-updated') {
        socket.emit(eventName, sanitized);
      } else {
        socket.emit(eventName, { ...extraPayload, room: sanitized });
      }
    });
  }
}

// Export singleton
export default new GameManager();
