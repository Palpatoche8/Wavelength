/**
 * Tests unitaires pour gameManager
 * Teste toutes les fonctionnalités du jeu multijoueur
 */

import gameManager from '../gameManager.js';

describe('GameManager - Création et gestion des rooms', () => {
  beforeEach(() => {
    // Nettoyer toutes les rooms avant chaque test
    gameManager.rooms.clear();
  });

  test('Créer une room avec un joueur', () => {
    const { roomCode, room } = gameManager.createRoom('player1', 'Alice');

    expect(roomCode).toBeTruthy();
    expect(roomCode).toHaveLength(4);
    expect(room.players).toHaveLength(1);
    expect(room.players[0].name).toBe('Alice');
    expect(room.players[0].isHost).toBe(true);
    expect(room.gameState).toBe('waiting');
  });

  test('Les codes de room doivent être uniques', () => {
    const { roomCode: code1 } = gameManager.createRoom('player1', 'Alice');
    const { roomCode: code2 } = gameManager.createRoom('player2', 'Bob');

    expect(code1).not.toBe(code2);
  });

  test('Rejoindre une room existante', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    const room = gameManager.joinRoom(roomCode, 'player2', 'Bob');

    expect(room).toBeTruthy();
    expect(room.players).toHaveLength(2);
    expect(room.players[1].name).toBe('Bob');
    expect(room.players[1].isHost).toBe(false);
  });

  test('Impossible de rejoindre une room inexistante', () => {
    const room = gameManager.joinRoom('XXXX', 'player2', 'Bob');
    expect(room).toBeNull();
  });

  test('Reconnexion avec le même nom (joueur déconnecté)', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    // Bob se déconnecte
    gameManager.markPlayerDisconnected(roomCode, 'player2');

    // Bob se reconnecte avec le même nom mais un nouveau socket ID
    const room = gameManager.joinRoom(roomCode, 'player2_new', 'Bob');

    expect(room).toBeTruthy();
    expect(room.players).toHaveLength(2);

    const bob = room.players.find(p => p.name === 'Bob');
    expect(bob.disconnected).toBe(false);
    expect(bob.id).toBe('player2_new'); // Nouveau socket ID
  });

  test('Impossible de rejoindre avec un nom déjà pris', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    // Essayer de rejoindre avec le même nom
    const room = gameManager.joinRoom(roomCode, 'player3', 'Bob');

    expect(room).toBeNull();
  });
});

describe('GameManager - Démarrage et rounds', () => {
  beforeEach(() => {
    gameManager.rooms.clear();
  });

  test('Démarrer une partie FFA avec 2 joueurs (mode cycle parallèle)', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    const room = gameManager.startGame(roomCode);

    expect(room).toBeTruthy();
    expect(room.gameState).toBe('collecting');
    expect(room.game).toBeTruthy();
    expect(room.game.currentCycle).toBe(1);
    expect(room.game.cycleMasters).toHaveLength(2);
    // Chaque master a sa carte et sa cible
    room.game.cycleMasters.forEach(m => {
      expect(m.card).toBeTruthy();
      expect(m.targetValue).toBeGreaterThanOrEqual(1);
      expect(m.targetValue).toBeLessThanOrEqual(20);
      expect(m.clue).toBeNull();
    });
  });

  test('Impossible de démarrer une partie avec moins de 2 joueurs', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    const room = gameManager.startGame(roomCode);

    expect(room).toBeNull();
  });

  test('Chaque joueur reçoit un master distinct au démarrage du cycle', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');
    gameManager.joinRoom(roomCode, 'player3', 'Charlie');

    const room = gameManager.startGame(roomCode);

    expect(room.game.cycleMasters).toHaveLength(3);
    const playerIds = new Set(room.game.cycleMasters.map(m => m.playerId));
    expect(playerIds.size).toBe(3);
  });

  test('Quand tous les indices sont soumis, on passe en phase guessing', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');
    gameManager.joinRoom(roomCode, 'player3', 'Charlie');

    const room = gameManager.startGame(roomCode);
    expect(room.gameState).toBe('collecting');

    gameManager.submitClue(roomCode, 'player1', 'Indice A');
    gameManager.submitClue(roomCode, 'player2', 'Indice B');
    expect(gameManager.getRoom(roomCode).gameState).toBe('collecting');

    gameManager.submitClue(roomCode, 'player3', 'Indice C');
    const after = gameManager.getRoom(roomCode);
    expect(after.gameState).toBe('guessing');
    expect(after.game.currentMasterIndex).toBe(0);
  });

  test('Le maître courant ne peut pas deviner sa propre cible', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    gameManager.startGame(roomCode);
    gameManager.submitClue(roomCode, 'player1', 'A');
    gameManager.submitClue(roomCode, 'player2', 'B');
    const room = gameManager.getRoom(roomCode);
    const currentMaster = room.game.cycleMasters[0];

    // Le maître essaie de deviner → null
    const bad = gameManager.submitGuess(roomCode, currentMaster.playerId, 10);
    expect(bad).toBeNull();
  });

  test('Après reveal, nextRound passe au maître suivant puis au cycle suivant', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    // 2 cycles × 2 joueurs = 4 thèmes
    const room = gameManager.startGame(roomCode, { totalRounds: 2 });
    expect(room.game.totalCycles).toBe(2);
    expect(room.game.totalRounds).toBe(4);

    // Phase 1 collecting
    gameManager.submitClue(roomCode, 'player1', 'A');
    gameManager.submitClue(roomCode, 'player2', 'B');

    // Phase 1 guessing : maître 1
    let game = gameManager.getRoom(roomCode).game;
    let currentMasterId = game.cycleMasters[game.currentMasterIndex].playerId;
    const other1 = ['player1', 'player2'].find(id => id !== currentMasterId);
    gameManager.submitGuess(roomCode, other1, 10);
    gameManager.revealResult(roomCode);

    // Passer au maître suivant du cycle 1
    gameManager.nextRound(roomCode);
    expect(gameManager.getRoom(roomCode).gameState).toBe('guessing');
    expect(gameManager.getRoom(roomCode).game.currentMasterIndex).toBe(1);

    // Faire deviner le 2e maître
    game = gameManager.getRoom(roomCode).game;
    currentMasterId = game.cycleMasters[game.currentMasterIndex].playerId;
    const other2 = ['player1', 'player2'].find(id => id !== currentMasterId);
    gameManager.submitGuess(roomCode, other2, 10);
    gameManager.revealResult(roomCode);

    // Fin du cycle 1 → cycle 2 en collecting
    gameManager.nextRound(roomCode);
    const afterCycle = gameManager.getRoom(roomCode);
    expect(afterCycle.gameState).toBe('collecting');
    expect(afterCycle.game.currentCycle).toBe(2);
    expect(afterCycle.game.cycleMasters.every(m => m.clue === null)).toBe(true);
  });

  test('La partie se termine à la fin du dernier cycle', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    // 1 cycle × 2 joueurs = 2 thèmes
    gameManager.startGame(roomCode, { totalRounds: 1 });
    gameManager.submitClue(roomCode, 'player1', 'A');
    gameManager.submitClue(roomCode, 'player2', 'B');

    // Révéler le maître 1
    let game = gameManager.getRoom(roomCode).game;
    let currentMasterId = game.cycleMasters[game.currentMasterIndex].playerId;
    gameManager.submitGuess(roomCode, ['player1', 'player2'].find(id => id !== currentMasterId), 10);
    gameManager.revealResult(roomCode);
    gameManager.nextRound(roomCode); // → maître 2

    // Révéler le maître 2
    game = gameManager.getRoom(roomCode).game;
    currentMasterId = game.cycleMasters[game.currentMasterIndex].playerId;
    gameManager.submitGuess(roomCode, ['player1', 'player2'].find(id => id !== currentMasterId), 10);
    gameManager.revealResult(roomCode);
    gameManager.nextRound(roomCode); // → fin

    expect(gameManager.getRoom(roomCode).gameState).toBe('finished');
  });
});

describe('GameManager - Soumission d\'indices et réponses', () => {
  beforeEach(() => {
    gameManager.rooms.clear();
  });

  test('Chaque joueur soumet son propre indice en phase collecting', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    gameManager.startGame(roomCode);

    const r1 = gameManager.submitClue(roomCode, 'player1', 'Mon indice A');
    expect(r1).toBeTruthy();
    const alice = r1.game.cycleMasters.find(m => m.playerId === 'player1');
    expect(alice.clue).toBe('Mon indice A');
    expect(r1.gameState).toBe('collecting'); // Bob n'a pas encore soumis

    const r2 = gameManager.submitClue(roomCode, 'player2', 'Indice B');
    expect(r2.gameState).toBe('guessing');
  });

  test('Un joueur hors de la room ne peut pas soumettre un indice', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');
    gameManager.startGame(roomCode);

    const bad = gameManager.submitClue(roomCode, 'player42', 'Intrus');
    expect(bad).toBeNull();
  });

  test('Les joueurs peuvent soumettre des réponses pour le maître courant', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    gameManager.startGame(roomCode);
    gameManager.submitClue(roomCode, 'player1', 'A');
    gameManager.submitClue(roomCode, 'player2', 'B');

    const game = gameManager.getRoom(roomCode).game;
    const currentMaster = game.cycleMasters[game.currentMasterIndex];
    const guesser = ['player1', 'player2'].find(id => id !== currentMaster.playerId);

    const updated = gameManager.submitGuess(roomCode, guesser, 15);
    expect(updated).toBeTruthy();
    const refreshed = updated.game.cycleMasters[updated.game.currentMasterIndex];
    expect(refreshed.guesses).toHaveLength(1);
    expect(refreshed.guesses[0].playerId).toBe(guesser);
    expect(refreshed.guesses[0].guessValue).toBe(15);
  });

  test('Le maître courant ne peut pas deviner sa cible', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    gameManager.startGame(roomCode);
    gameManager.submitClue(roomCode, 'player1', 'A');
    gameManager.submitClue(roomCode, 'player2', 'B');

    const game = gameManager.getRoom(roomCode).game;
    const currentMaster = game.cycleMasters[game.currentMasterIndex];

    const bad = gameManager.submitGuess(roomCode, currentMaster.playerId, 15);
    expect(bad).toBeNull();
  });

  test('Tous les joueurs répondent → passage auto en revealing', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');
    gameManager.joinRoom(roomCode, 'player3', 'Charlie');

    gameManager.startGame(roomCode);
    gameManager.submitClue(roomCode, 'player1', 'A');
    gameManager.submitClue(roomCode, 'player2', 'B');
    gameManager.submitClue(roomCode, 'player3', 'C');

    const game = gameManager.getRoom(roomCode).game;
    const currentMaster = game.cycleMasters[game.currentMasterIndex];
    const others = ['player1', 'player2', 'player3'].filter(id => id !== currentMaster.playerId);

    let room = gameManager.submitGuess(roomCode, others[0], 10);
    expect(room.gameState).toBe('guessing'); // il manque le 2e

    room = gameManager.submitGuess(roomCode, others[1], 12);
    expect(room.gameState).toBe('revealing');
  });
});

describe('GameManager - Calcul des scores', () => {
  beforeEach(() => {
    gameManager.rooms.clear();
  });

  test('Calcul du score en difficulté normale', () => {
    const { points, zone } = gameManager.calculateScore(10, 10, 'normal');
    expect(points).toBe(4);
    expect(zone).toBe('green');

    const { points: p2, zone: z2 } = gameManager.calculateScore(10, 11, 'normal');
    expect(p2).toBe(3);
    expect(z2).toBe('yellow');

    const { points: p3, zone: z3 } = gameManager.calculateScore(10, 12, 'normal');
    expect(p3).toBe(2);
    expect(z3).toBe('orange');

    const { points: p4, zone: z4 } = gameManager.calculateScore(10, 13, 'normal');
    expect(p4).toBe(0);
    expect(z4).toBe('white');
  });

  test('Révéler le résultat et calculer les scores (mode FFA cycle parallèle)', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    gameManager.startGame(roomCode);
    gameManager.submitClue(roomCode, 'player1', 'A');
    gameManager.submitClue(roomCode, 'player2', 'B');

    const game = gameManager.getRoom(roomCode).game;
    const currentMaster = game.cycleMasters[game.currentMasterIndex];
    const guesser = ['player1', 'player2'].find(id => id !== currentMaster.playerId);

    // Forcer une cible connue pour le test
    currentMaster.targetValue = 10;
    gameManager.submitGuess(roomCode, guesser, 10); // Réponse parfaite

    const { result } = gameManager.revealResult(roomCode);

    expect(result.targetValue).toBe(10);
    expect(result.guesses).toHaveLength(1);
    expect(result.guesses[0].points).toBe(4);
    expect(result.guesses[0].zone).toBe('green');

    const updatedPlayer = gameManager.getRoom(roomCode).players.find(p => p.id === guesser);
    expect(updatedPlayer.score).toBe(4);
  });
});

describe('GameManager - Réinitialisation et rejouer', () => {
  beforeEach(() => {
    gameManager.rooms.clear();
  });

  test('Réinitialiser une partie remet les scores à 0', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    const room = gameManager.startGame(roomCode);

    // Donner des scores aux joueurs
    room.players[0].score = 10;
    room.players[1].score = 15;

    const resetRoom = gameManager.resetGame(roomCode);

    expect(resetRoom.gameState).toBe('waiting');
    expect(resetRoom.game).toBeNull();
    expect(resetRoom.players[0].score).toBe(0);
    expect(resetRoom.players[1].score).toBe(0);
  });

  test('Réinitialiser remet aussi les scores d\'équipe à 0', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    const room = gameManager.startGame(roomCode, { gameMode: 'teams' });

    // Donner des scores aux équipes
    room.teams.blue.score = 20;
    room.teams.red.score = 15;

    const resetRoom = gameManager.resetGame(roomCode);

    expect(resetRoom.teams.blue.score).toBe(0);
    expect(resetRoom.teams.red.score).toBe(0);
  });
});

describe('GameManager - Déconnexion et reconnexion', () => {
  beforeEach(() => {
    gameManager.rooms.clear();
  });

  test('Marquer un joueur comme déconnecté', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    const room = gameManager.joinRoom(roomCode, 'player2', 'Bob');

    const updatedRoom = gameManager.markPlayerDisconnected(roomCode, 'player2');

    const bob = updatedRoom.players.find(p => p.name === 'Bob');
    expect(bob.disconnected).toBe(true);
    expect(bob.disconnectedAt).toBeTruthy();
  });

  test('Si l\'hôte se déconnecte, promouvoir un autre joueur', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    const updatedRoom = gameManager.markPlayerDisconnected(roomCode, 'player1');

    const alice = updatedRoom.players.find(p => p.name === 'Alice');
    const bob = updatedRoom.players.find(p => p.name === 'Bob');

    expect(alice.isHost).toBe(false);
    expect(bob.isHost).toBe(true);
  });

  test('Nettoyage des joueurs déconnectés depuis plus de 30s', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    gameManager.markPlayerDisconnected(roomCode, 'player2');

    // Simuler un déconnexion de plus de 30s
    const room = gameManager.getRoom(roomCode);
    const bob = room.players.find(p => p.name === 'Bob');
    bob.disconnectedAt = new Date(Date.now() - 31000); // 31 secondes

    const updatedRoom = gameManager.cleanupDisconnectedPlayers(roomCode);

    expect(updatedRoom.players).toHaveLength(1);
    expect(updatedRoom.players.find(p => p.name === 'Bob')).toBeUndefined();
  });
});

describe('GameManager - Mode Teams', () => {
  beforeEach(() => {
    gameManager.rooms.clear();
  });

  test('Démarrer une partie en mode teams', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');
    gameManager.joinRoom(roomCode, 'player3', 'Charlie');
    gameManager.joinRoom(roomCode, 'player4', 'David');

    const room = gameManager.startGame(roomCode, { gameMode: 'teams' });

    expect(room.settings.gameMode).toBe('teams');
    expect(room.game.currentTeam).toBe('blue'); // Première équipe à jouer
    expect(room.teams.blue.players.length).toBeGreaterThan(0);
    expect(room.teams.red.players.length).toBeGreaterThan(0);
  });

  test('Les équipes alternent à chaque round', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');
    gameManager.joinRoom(roomCode, 'player3', 'Charlie');
    gameManager.joinRoom(roomCode, 'player4', 'David');

    const room = gameManager.startGame(roomCode, { gameMode: 'teams' });
    expect(room.game.currentTeam).toBe('blue');
    expect(room.game.currentRound).toBe(1); // Round 1, équipe bleue

    const psychic = room.game.psychicId;
    gameManager.submitClue(roomCode, psychic, 'Test');
    gameManager.submitGuess(roomCode, room.players.find(p => p.id !== psychic && p.team === 'blue').id, 10);
    gameManager.revealResult(roomCode);

    // Passer au round 2 (alternance vers équipe rouge)
    const room1 = gameManager.nextRound(roomCode);
    expect(room1.game.currentTeam).toBe('red');
    expect(room1.game.currentRound).toBe(2);
  });
});

describe('GameManager - Reconnexion et join en cours', () => {
  beforeEach(() => {
    gameManager.rooms.clear();
  });

  test('Rejoindre une partie déjà en cours (mode FFA parallèle)', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');
    gameManager.startGame(roomCode);

    const room = gameManager.getRoom(roomCode);
    expect(room.gameState).toBe('collecting');

    // Un nouveau joueur doit pouvoir rejoindre même en cours
    const joinedRoom = gameManager.joinRoom(roomCode, 'player3', 'Charlie');
    expect(joinedRoom).toBeTruthy();
    expect(joinedRoom.players).toHaveLength(3);
    expect(joinedRoom.players[2].name).toBe('Charlie');
  });

  test('Quitter et rejoindre avec récupération du score (partie en cours)', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');
    gameManager.joinRoom(roomCode, 'player3', 'Charlie');

    gameManager.startGame(roomCode);

    // Collecting : tous soumettent leur indice
    gameManager.submitClue(roomCode, 'player1', 'A');
    gameManager.submitClue(roomCode, 'player2', 'B');
    gameManager.submitClue(roomCode, 'player3', 'C');

    // Guessing : les 2 autres devinent près de la cible du maître courant
    let game = gameManager.getRoom(roomCode).game;
    const currentMaster = game.cycleMasters[game.currentMasterIndex];
    const target = currentMaster.targetValue;
    const guessers = ['player1', 'player2', 'player3'].filter(id => id !== currentMaster.playerId);
    gameManager.submitGuess(roomCode, guessers[0], target); // Score parfait
    gameManager.submitGuess(roomCode, guessers[1], target); // Score parfait

    gameManager.revealResult(roomCode);
    const testPlayerId = guessers[0];
    let room = gameManager.getRoom(roomCode);
    const playerBefore = room.players.find(p => p.id === testPlayerId);
    expect(playerBefore.score).toBeGreaterThan(0);
    const scoreBefore = playerBefore.score;

    // Déconnexion + reconnexion sous le même nom
    gameManager.markPlayerDisconnected(roomCode, testPlayerId);
    room = gameManager.getRoom(roomCode);
    const disc = room.players.find(p => p.name === playerBefore.name);
    expect(disc.disconnected).toBe(true);

    const rejoined = gameManager.joinRoom(roomCode, 'new_socket_id', playerBefore.name);
    const after = rejoined.players.find(p => p.name === playerBefore.name);
    expect(after.disconnected).toBe(false);
    expect(after.score).toBe(scoreBefore);
    expect(after.id).toBe('new_socket_id');
  });

  test('Quitter en phase waiting supprime le joueur définitivement', () => {
    const { roomCode } = gameManager.createRoom('player1', 'Alice');
    gameManager.joinRoom(roomCode, 'player2', 'Bob');

    let room = gameManager.getRoom(roomCode);
    expect(room.players).toHaveLength(2);
    expect(room.gameState).toBe('waiting');

    // Quitter en phase waiting
    gameManager.leaveRoom(roomCode, 'player2');
    room = gameManager.getRoom(roomCode);

    expect(room.players).toHaveLength(1);
    expect(room.players.find(p => p.name === 'Bob')).toBeUndefined();

    // Rejoindre à nouveau crée un nouveau joueur
    const rejoinedRoom = gameManager.joinRoom(roomCode, 'player2_new', 'Bob');
    expect(rejoinedRoom.players).toHaveLength(2);
    const newBob = rejoinedRoom.players.find(p => p.name === 'Bob');
    expect(newBob).toBeTruthy();
    expect(newBob.score).toBe(0); // Nouveau joueur, score à 0
  });
});

describe('GameManager - Sanitization des données sensibles', () => {
  beforeEach(() => {
    gameManager.rooms.clear();
  });

  test('La cible d\'un autre maître est masquée pendant la phase collecting', () => {
    const { roomCode } = gameManager.createRoom('p1', 'Alice');
    gameManager.joinRoom(roomCode, 'p2', 'Bob');
    gameManager.startGame(roomCode);

    const forAlice = gameManager.getSanitizedRoom(roomCode, 'p1');
    const aliceMaster = forAlice.game.cycleMasters.find(m => m.playerId === 'p1');
    const bobMaster = forAlice.game.cycleMasters.find(m => m.playerId === 'p2');

    // Alice voit sa propre cible mais pas celle de Bob
    expect(aliceMaster.targetValue).toBeGreaterThanOrEqual(1);
    expect(bobMaster.targetValue).toBeNull();
  });

  test('Les guesses pour le maître courant sont anonymisées pour les autres', () => {
    const { roomCode } = gameManager.createRoom('p1', 'Alice');
    gameManager.joinRoom(roomCode, 'p2', 'Bob');
    gameManager.joinRoom(roomCode, 'p3', 'Charlie');
    gameManager.startGame(roomCode);

    gameManager.submitClue(roomCode, 'p1', 'A');
    gameManager.submitClue(roomCode, 'p2', 'B');
    gameManager.submitClue(roomCode, 'p3', 'C');

    const game = gameManager.getRoom(roomCode).game;
    const currentMaster = game.cycleMasters[game.currentMasterIndex];
    const guessers = ['p1', 'p2', 'p3'].filter(id => id !== currentMaster.playerId);
    gameManager.submitGuess(roomCode, guessers[0], 7);

    const forOther = gameManager.getSanitizedRoom(roomCode, guessers[1]);
    const curForOther = forOther.game.cycleMasters[game.currentMasterIndex];
    const otherView = curForOther.guesses.find(g => g.playerId === guessers[0]);
    expect(otherView.hasAnswered).toBe(true);
    expect(otherView.guessValue).toBeUndefined();

    // Le joueur voit sa propre guess
    const forSelf = gameManager.getSanitizedRoom(roomCode, guessers[0]);
    const curForSelf = forSelf.game.cycleMasters[game.currentMasterIndex];
    const selfView = curForSelf.guesses.find(g => g.playerId === guessers[0]);
    expect(selfView.guessValue).toBe(7);
  });

  test('Après le reveal, les scores et la cible du maître courant sont visibles pour tous', () => {
    const { roomCode } = gameManager.createRoom('p1', 'Alice');
    gameManager.joinRoom(roomCode, 'p2', 'Bob');
    gameManager.startGame(roomCode);

    gameManager.submitClue(roomCode, 'p1', 'A');
    gameManager.submitClue(roomCode, 'p2', 'B');

    const game = gameManager.getRoom(roomCode).game;
    const currentMaster = game.cycleMasters[game.currentMasterIndex];
    const guesser = ['p1', 'p2'].find(id => id !== currentMaster.playerId);
    gameManager.submitGuess(roomCode, guesser, 10);
    gameManager.revealResult(roomCode);

    const forGuesser = gameManager.getSanitizedRoom(roomCode, guesser);
    const revealedMaster = forGuesser.game.cycleMasters[game.currentMasterIndex];
    expect(revealedMaster.scored).toBe(true);
    expect(revealedMaster.targetValue).not.toBeNull();
    expect(revealedMaster.guesses[0].guessValue).toBe(10);
  });

  test('Le deck complet n\'est jamais exposé', () => {
    const { roomCode } = gameManager.createRoom('p1', 'Alice');
    gameManager.joinRoom(roomCode, 'p2', 'Bob');
    gameManager.startGame(roomCode);

    const sanitized = gameManager.getSanitizedRoom(roomCode, 'p1');
    expect(sanitized.game.deck).toBeUndefined();
    expect(sanitized.game.cycleMasters).toBeDefined();
  });
});

describe('GameManager - Cycles et ordre des maîtres', () => {
  beforeEach(() => {
    gameManager.rooms.clear();
  });

  test('totalRounds définit le nombre de cycles, totalThemes = cycles × joueurs', () => {
    const { roomCode } = gameManager.createRoom('p1', 'Alice');
    gameManager.joinRoom(roomCode, 'p2', 'Bob');
    gameManager.joinRoom(roomCode, 'p3', 'Charlie');

    const room = gameManager.startGame(roomCode, { totalRounds: 2 });
    expect(room.game.totalCycles).toBe(2);
    expect(room.game.totalRounds).toBe(6); // 2 cycles × 3 joueurs
    expect(room.game.currentCycle).toBe(1);
  });

  test('Chaque joueur est maître exactement une fois par cycle', () => {
    const { roomCode } = gameManager.createRoom('p1', 'Alice');
    gameManager.joinRoom(roomCode, 'p2', 'Bob');
    gameManager.joinRoom(roomCode, 'p3', 'Charlie');

    const room = gameManager.startGame(roomCode, { totalRounds: 1 });
    const masterIds = new Set(room.game.cycleMasters.map(m => m.playerId));
    expect(masterIds.size).toBe(3); // 3 joueurs distincts
    expect(room.game.cycleMasters).toHaveLength(3);
  });
});
