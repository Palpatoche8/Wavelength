/**
 * Gestionnaires d'événements Socket.IO pour WaveLength
 */

import gameManager from '../game/gameManager.js';
import customCardsManager from '../game/customCardsManager.js';

/**
 * Configure les gestionnaires d'événements Socket.IO
 * @param {Object} io - Instance Socket.IO
 */
export function setupSocketHandlers(io) {
  // Helper pour obtenir la liste des rooms publiques (waiting, non solo, non privées)
  const getPublicRoomsList = () => {
    return gameManager.getAllRooms()
      .filter(room => room.gameState === 'waiting' && !room.settings?.isPrivate && room.settings?.gameMode !== 'solo')
      .map(room => ({
        code: room.code,
        playerCount: room.players.filter(p => !p.disconnected).length,
        hostName: room.players.find(p => p.isHost)?.name || 'Inconnu',
        gameMode: room.settings?.gameMode || 'ffa',
        createdAt: room.createdAt
      }));
  };

  // Helper pour broadcast la liste à tous
  const broadcastRoomsList = () => {
    io.emit('rooms-list-updated', { rooms: getPublicRoomsList() });
  };

  io.on('connection', (socket) => {
    console.log(`🔌 Nouveau client connecté: ${socket.id}`);

    // Envoyer la liste des rooms disponibles au nouveau client
    socket.emit('rooms-list-updated', { rooms: getPublicRoomsList() });

    // Récupérer la liste des rooms publiques à la demande
    socket.on('list-rooms', () => {
      socket.emit('rooms-list-updated', { rooms: getPublicRoomsList() });
    });

    // Créer une nouvelle room
    socket.on('create-room', ({ playerName, isPrivate, gameMode }) => {
      console.log(`📝 Demande de création de room par ${playerName}`);

      const { roomCode, room } = gameManager.createRoom(socket.id, playerName);

      // Appliquer les paramètres initiaux
      if (isPrivate) {
        room.settings.isPrivate = true;
      }
      if (gameMode) {
        room.settings.gameMode = gameMode;
      }

      // Rejoindre la room Socket.IO
      socket.join(roomCode);

      // Envoyer la confirmation au créateur (sanitisée pour ce joueur)
      socket.emit('room-created', {
        success: true,
        roomCode,
        room: gameManager.getSanitizedRoom(roomCode, socket.id)
      });

      // Informer tous les clients de la room (chacun reçoit sa version sanitisée)
      gameManager.emitSanitizedRoom(io, roomCode, 'room-updated');

      // Diffuser la mise à jour de la liste des rooms publiques
      broadcastRoomsList();
    });

    // Rejoindre une room existante
    socket.on('join-room', ({ roomCode, playerName }) => {
      console.log(`🚪 ${playerName} tente de rejoindre ${roomCode}`);

      // Vérifier d'abord si la room existe
      const existingRoom = gameManager.getRoom(roomCode);

      if (!existingRoom) {
        socket.emit('join-room-error', {
          success: false,
          message: `La room ${roomCode} n'existe pas`
        });
        return;
      }

      const room = gameManager.joinRoom(roomCode, socket.id, playerName);

      if (!room) {
        socket.emit('join-room-error', {
          success: false,
          message: `Erreur lors du join`
        });
        return;
      }

      // Rejoindre la room Socket.IO
      socket.join(roomCode.toUpperCase());

      // Confirmer au joueur qu'il a rejoint (sanitisé pour ce joueur)
      socket.emit('room-joined', {
        success: true,
        roomCode: roomCode.toUpperCase(),
        room: gameManager.getSanitizedRoom(roomCode.toUpperCase(), socket.id)
      });

      // Si la partie est en cours et que le joueur qui rejoint est le psychique, lui envoyer la cible
      if (room.gameState === 'playing' && room.game && room.game.psychicId === socket.id) {
        socket.emit('target-revealed', {
          targetValue: room.game.targetValue
        });
      }

      // Informer tous les clients de la room (chacun reçoit sa version sanitisée)
      gameManager.emitSanitizedRoom(io, roomCode.toUpperCase(), 'room-updated');

      // Notifier les autres joueurs
      socket.to(roomCode.toUpperCase()).emit('player-joined', {
        playerId: socket.id,
        playerName
      });

      // Diffuser la mise à jour de la liste (playerCount change)
      broadcastRoomsList();
    });

    // Quitter une room
    socket.on('leave-room', ({ roomCode }) => {
      console.log(`👋 ${socket.id} quitte ${roomCode}`);

      const existingRoom = gameManager.getRoom(roomCode);

      // Toujours faire socket.leave pour éviter les fuites d'events entre rooms
      socket.leave(roomCode);

      if (!existingRoom) {
        socket.emit('left-room', { success: true });
        return;
      }

      let room;

      // Si la partie est en attente, retirer complètement le joueur
      if (existingRoom.gameState === 'waiting') {
        room = gameManager.leaveRoom(roomCode, socket.id);

        if (room) {
          gameManager.emitSanitizedRoom(io, roomCode, 'room-updated');
          io.to(roomCode).emit('player-left', {
            playerId: socket.id
          });
        }
      } else {
        // Si la partie est en cours, marquer comme déconnecté pour permettre la reconnexion
        const playerBefore = existingRoom.players.find(p => p.id === socket.id);
        const wasPsychic = existingRoom.game && existingRoom.game.psychicId === socket.id;

        room = gameManager.markPlayerDisconnected(roomCode, socket.id);

        if (room) {
          gameManager.emitSanitizedRoom(io, roomCode, 'room-updated');
          io.to(roomCode).emit('player-disconnected', {
            playerId: socket.id,
            playerName: playerBefore?.name
          });

          // Si le maître a été réassigné, envoyer la cible au nouveau maître
          if (wasPsychic && room.game && room.game.psychicId && room.game.psychicId !== socket.id) {
            const newPsychicSocket = io.sockets.sockets.get(room.game.psychicId);
            if (newPsychicSocket) {
              newPsychicSocket.emit('target-revealed', {
                targetValue: room.game.targetValue
              });
              console.log(`🎯 Cible ${room.game.targetValue} envoyée au nouveau maître ${room.game.psychicId}`);
            }
            io.to(roomCode).emit('psychic-changed', {
              newPsychicId: room.game.psychicId
            });
          }

          // Nettoyer après 30 secondes si pas de reconnexion
          setTimeout(() => {
            const cleanedRoom = gameManager.cleanupDisconnectedPlayers(roomCode);
            if (cleanedRoom) {
              gameManager.emitSanitizedRoom(io, roomCode, 'room-updated');
            }
          }, 30000);
        }
      }

      socket.emit('left-room', { success: true });

      // Diffuser la mise à jour de la liste
      broadcastRoomsList();
    });

    // ========== GESTION DU JEU ==========

    // Démarrer la partie
    socket.on('start-game', ({ roomCode, settings }) => {
      console.log(`🎮 Demande de démarrage de partie dans ${roomCode}`);

      // startGame() appelle nextRound() en interne, donc la room est déjà au round 1
      const room = gameManager.startGame(roomCode, settings);

      if (!room) {
        socket.emit('start-game-error', {
          success: false,
          message: 'Impossible de démarrer la partie'
        });
        return;
      }

      // Envoyer l'état du jeu à tous les joueurs (chacun reçoit sa version sanitisée)
      gameManager.emitSanitizedRoom(io, roomCode, 'game-started', { success: true });

      // Diffuser la liste (la room n'est plus 'waiting')
      broadcastRoomsList();

      // Délai pour permettre au front de monter GamePlay
      setTimeout(() => {
        const currentRoom = gameManager.getRoom(roomCode);
        if (!currentRoom) return;

        // Mode FFA parallèle : envoyer sa cible/thème privé à CHAQUE maître
        if (currentRoom.game && currentRoom.game.cycleMasters) {
          currentRoom.game.cycleMasters.forEach(master => {
            const sock = io.sockets.sockets.get(master.playerId);
            if (sock) {
              sock.emit('your-master-info', {
                card: master.card,
                targetValue: master.targetValue
              });
            }
          });
          return;
        }

        // Mode séquentiel (solo/teams)
        if (currentRoom.gameState !== 'playing') return;

        gameManager.emitSanitizedRoom(io, roomCode, 'round-started', { success: true });

        if (currentRoom.game && currentRoom.game.psychicId) {
          const psychicSocket = io.sockets.sockets.get(currentRoom.game.psychicId);
          if (psychicSocket) {
            psychicSocket.emit('target-revealed', {
              targetValue: currentRoom.game.targetValue
            });
            console.log(`🎯 Cible ${currentRoom.game.targetValue} envoyée au psychique ${currentRoom.game.psychicId}`);
          }
        }

        if (currentRoom.settings.timerEnabled) {
          const onTick = (remainingTime) => {
            io.to(roomCode).emit('timer-tick', { remainingTime, roomCode });
          };
          const onExpire = (rc) => {
            io.to(rc).emit('timer-expired', { roomCode: rc });
          };
          gameManager.startRoundTimer(roomCode, 'psychic', onTick, onExpire);
        }
      }, 100);
    });

    // Le maître change la carte/thème actuelle
    socket.on('refresh-card', ({ roomCode }) => {
      console.log(`🔀 Demande de changement de carte dans ${roomCode} par ${socket.id}`);

      const room = gameManager.refreshCurrentCard(roomCode, socket.id);

      if (!room) {
        socket.emit('refresh-card-error', {
          success: false,
          message: 'Impossible de changer la carte'
        });
        return;
      }

      // Informer tous les joueurs du changement de carte (chacun reçoit sa version sanitisée)
      gameManager.emitSanitizedRoom(io, roomCode, 'card-refreshed', { success: true });
    });

    // Le psychique soumet un indice (ou chaque joueur en FFA parallèle)
    socket.on('submit-clue', ({ roomCode, clue }) => {
      console.log(`💡 Indice soumis dans ${roomCode}: "${clue}"`);

      const beforeRoom = gameManager.getRoom(roomCode);
      const wasCollecting = beforeRoom && beforeRoom.gameState === 'collecting';

      const room = gameManager.submitClue(roomCode, socket.id, clue);

      if (!room) {
        socket.emit('submit-clue-error', {
          success: false,
          message: 'Erreur lors de la soumission de l\'indice'
        });
        return;
      }

      // Confirmation privée au joueur qui vient de soumettre (utile en collecting)
      socket.emit('clue-accepted', { success: true });

      // Mode FFA parallèle
      if (wasCollecting) {
        // Diffuser le nouvel état (room sanitisée)
        gameManager.emitSanitizedRoom(io, roomCode, 'room-updated');

        // Si on vient de passer en 'guessing', annoncer le 1er maître
        if (room.gameState === 'guessing') {
          gameManager.emitSanitizedRoom(io, roomCode, 'master-reveal-start', {
            currentMasterIndex: room.game.currentMasterIndex
          });
        }
        return;
      }

      // Mode séquentiel (solo/teams) : ancien comportement
      gameManager.emitSanitizedRoom(io, roomCode, 'clue-submitted', { success: true, clue });

      if (room.settings.timerEnabled) {
        const onTick = (remainingTime) => {
          io.to(roomCode).emit('timer-tick', { remainingTime, roomCode });
        };
        const onExpire = (rc) => {
          const expiredRoom = gameManager.getRoom(rc);
          if (expiredRoom && expiredRoom.gameState === 'playing') {
            expiredRoom.gameState = 'revealing';
            const resultData = gameManager.revealResult(rc);
            if (resultData) {
              gameManager.emitSanitizedRoom(io, rc, 'result-revealed', {
                success: true,
                result: resultData.result
              });
              gameManager.emitSanitizedRoom(io, rc, 'room-updated');
            }
          }
          io.to(rc).emit('timer-expired', { roomCode: rc });
        };
        gameManager.startRoundTimer(roomCode, 'players', onTick, onExpire);
      }
    });

    // Les joueurs soumettent leur réponse
    socket.on('submit-guess', ({ roomCode, value }) => {
      console.log(`🎯 Réponse soumise dans ${roomCode}: ${value}`);

      const room = gameManager.submitGuess(roomCode, socket.id, value);

      if (!room) {
        socket.emit('submit-guess-error', {
          success: false,
          message: 'Erreur lors de la soumission de la réponse'
        });
        return;
      }

      // Confirmation privée au joueur qui vient de soumettre
      socket.emit('guess-accepted', {
        success: true,
        value
      });

      // Si on est encore en 'playing' (pas tous répondu), broadcast la room sanitisée
      // pour que l'UI affiche "N/M ont validé" sans exposer les valeurs
      if (room.gameState === 'playing') {
        gameManager.emitSanitizedRoom(io, roomCode, 'room-updated');
        return;
      }

      // Sinon on est passé à 'revealing' : déclencher le reveal
      const resultData = gameManager.revealResult(roomCode);

      if (resultData) {
        // Informer tous les joueurs du résultat (chacun reçoit sa version sanitisée - reveal visible)
        gameManager.emitSanitizedRoom(io, roomCode, 'result-revealed', {
          success: true,
          result: resultData.result
        });
        gameManager.emitSanitizedRoom(io, roomCode, 'room-updated');
      }
    });

    // Helper : annonce un nouveau round
    const announceNewRound = (roomCode, room) => {
      // Mode FFA parallèle : annoncer selon la nouvelle phase
      if (room.game && room.game.cycleMasters) {
        if (room.gameState === 'guessing') {
          // Maître suivant du cycle : annonce + redistribuer les cibles privées
          gameManager.emitSanitizedRoom(io, roomCode, 'master-reveal-start', {
            currentMasterIndex: room.game.currentMasterIndex
          });
        } else if (room.gameState === 'collecting') {
          // Nouveau cycle : re-envoyer à chaque maître son card/target
          gameManager.emitSanitizedRoom(io, roomCode, 'cycle-started', {
            currentCycle: room.game.currentCycle
          });
          room.game.cycleMasters.forEach(master => {
            const sock = io.sockets.sockets.get(master.playerId);
            if (sock) {
              sock.emit('your-master-info', {
                card: master.card,
                targetValue: master.targetValue
              });
            }
          });
        }
        return;
      }

      // Mode séquentiel (solo/teams)
      gameManager.emitSanitizedRoom(io, roomCode, 'round-started', { success: true });
      const psychicSocket = io.sockets.sockets.get(room.game.psychicId);
      if (psychicSocket) {
        psychicSocket.emit('target-revealed', { targetValue: room.game.targetValue });
        console.log(`🎯 Cible ${room.game.targetValue} envoyée au psychique ${room.game.psychicId}`);
      }
      if (room.settings.timerEnabled) {
        const onTick = (remainingTime) => {
          io.to(roomCode).emit('timer-tick', { remainingTime, roomCode });
        };
        const onExpire = (rc) => {
          io.to(rc).emit('timer-expired', { roomCode: rc });
        };
        gameManager.startRoundTimer(roomCode, 'psychic', onTick, onExpire);
      }
    };

    // Passer au tour suivant
    socket.on('next-round', ({ roomCode }) => {
      console.log(`▶️ Passage au tour suivant dans ${roomCode}`);

      const room = gameManager.nextRound(roomCode);

      if (!room) {
        socket.emit('next-round-error', {
          success: false,
          message: 'Erreur lors du passage au tour suivant'
        });
        return;
      }

      if (room.gameState === 'finished') {
        gameManager.emitSanitizedRoom(io, roomCode, 'game-finished', { success: true });
      } else {
        announceNewRound(roomCode, room);
      }
    });

    // Passer au tour suivant avec le même thème
    socket.on('next-round-same-card', ({ roomCode }) => {
      console.log(`🔄 Passage au tour suivant (même thème) dans ${roomCode}`);

      const room = gameManager.nextRoundSameCard(roomCode);

      if (!room) {
        socket.emit('next-round-error', {
          success: false,
          message: 'Erreur lors du passage au tour suivant'
        });
        return;
      }

      if (room.gameState === 'finished') {
        gameManager.emitSanitizedRoom(io, roomCode, 'game-finished', { success: true });
      } else {
        announceNewRound(roomCode, room);
      }
    });

    // Rejouer (réinitialiser la partie)
    socket.on('reset-game', ({ roomCode }) => {
      console.log(`🔄 Réinitialisation de la partie dans ${roomCode}`);

      const room = gameManager.resetGame(roomCode);

      if (!room) {
        socket.emit('reset-game-error', {
          success: false,
          message: 'Erreur lors de la réinitialisation'
        });
        return;
      }

      gameManager.emitSanitizedRoom(io, roomCode, 'game-reset', { success: true });

      // La room redevient 'waiting'
      broadcastRoomsList();
    });

    // Mettre à jour les paramètres d'une room (avant de démarrer)
    socket.on('update-settings', ({ roomCode, settings }) => {
      console.log(`⚙️ Mise à jour des paramètres pour ${roomCode}`);

      const room = gameManager.updateSettings(roomCode, settings);

      if (!room) {
        socket.emit('update-settings-error', {
          success: false,
          message: 'Room introuvable'
        });
        return;
      }

      // Informer tous les joueurs des nouveaux paramètres
      io.to(roomCode).emit('settings-updated', {
        success: true,
        settings: room.settings,
        room
      });
    });

    // ========== DÉCONNEXION ==========

    // Déconnexion du client
    socket.on('disconnect', () => {
      console.log(`❌ Client déconnecté: ${socket.id}`);

      // Marquer le joueur comme déconnecté (grace period de 30s)
      const rooms = gameManager.getAllRooms();
      rooms.forEach(room => {
        const player = room.players.find(p => p.id === socket.id);
        if (player) {
          // Si la partie est en attente, retirer immédiatement
          if (room.gameState === 'waiting') {
            const updatedRoom = gameManager.leaveRoom(room.code, socket.id);
            if (updatedRoom) {
              gameManager.emitSanitizedRoom(io, room.code, 'room-updated');
              io.to(room.code).emit('player-left', {
                playerId: socket.id,
                playerName: player.name
              });
            }
          } else {
            // Si la partie est en cours, marquer comme déconnecté
            const wasPsychic = room.game && room.game.psychicId === socket.id;
            const updatedRoom = gameManager.markPlayerDisconnected(room.code, socket.id);
            if (updatedRoom) {
              gameManager.emitSanitizedRoom(io, room.code, 'room-updated');
              io.to(room.code).emit('player-disconnected', {
                playerId: socket.id,
                playerName: player.name
              });

              // Si le maître a été réassigné, envoyer la cible au nouveau maître
              if (wasPsychic && updatedRoom.game && updatedRoom.game.psychicId && updatedRoom.game.psychicId !== socket.id) {
                const newPsychicSocket = io.sockets.sockets.get(updatedRoom.game.psychicId);
                if (newPsychicSocket) {
                  newPsychicSocket.emit('target-revealed', {
                    targetValue: updatedRoom.game.targetValue
                  });
                  console.log(`🎯 Cible ${updatedRoom.game.targetValue} envoyée au nouveau maître ${updatedRoom.game.psychicId}`);
                }
                io.to(room.code).emit('psychic-changed', {
                  newPsychicId: updatedRoom.game.psychicId
                });
              }

              // Nettoyer après 30 secondes
              setTimeout(() => {
                const cleanedRoom = gameManager.cleanupDisconnectedPlayers(room.code);
                if (cleanedRoom) {
                  gameManager.emitSanitizedRoom(io, room.code, 'room-updated');
                } else {
                  console.log(`🗑️ Room ${room.code} supprimée après nettoyage`);
                }
                broadcastRoomsList();
              }, 30000); // 30 secondes
            }
          }
        }
      });

      // Diffuser la mise à jour de la liste
      broadcastRoomsList();
    });

    // ========== CHAT ==========

    // Envoyer un message dans le chat de la room
    socket.on('chat-message', ({ roomCode, message }) => {
      if (!roomCode || !message || typeof message !== 'string') return;

      const trimmed = message.trim().slice(0, 200);
      if (!trimmed) return;

      const room = gameManager.getRoom(roomCode);
      if (!room) return;

      const player = room.players.find(p => p.id === socket.id);
      if (!player) return;

      const chatMessage = {
        id: `${Date.now()}-${socket.id}`,
        playerId: socket.id,
        playerName: player.name,
        team: player.team || null,
        message: trimmed,
        timestamp: new Date().toISOString()
      };

      io.to(roomCode).emit('chat-message', chatMessage);
    });

    // ========== CUSTOM CARDS ==========

    // Ajouter une carte personnalisée
    socket.on('add-custom-card', ({ roomCode, card }) => {
      const newCard = customCardsManager.addCard(roomCode, card);
      io.to(roomCode).emit('custom-card-added', { card: newCard });
    });

    // Supprimer une carte personnalisée
    socket.on('remove-custom-card', ({ roomCode, cardId }) => {
      const success = customCardsManager.removeCard(roomCode, cardId);
      if (success) {
        io.to(roomCode).emit('custom-card-removed', { cardId });
      }
    });

    // Importer des cartes
    socket.on('import-custom-cards', ({ roomCode, cards }) => {
      try {
        const imported = customCardsManager.importCards(roomCode, cards);
        io.to(roomCode).emit('custom-cards-imported', { cards: imported });
      } catch (error) {
        socket.emit('import-error', { message: error.message });
      }
    });

    // Exporter des cartes
    socket.on('export-custom-cards', ({ roomCode }) => {
      const json = customCardsManager.exportCards(roomCode);
      socket.emit('custom-cards-exported', { json });
    });

    // Debug: obtenir l'état d'une room (sanitisé pour le demandeur)
    socket.on('get-room-state', ({ roomCode }) => {
      const room = gameManager.getSanitizedRoom(roomCode, socket.id);
      socket.emit('room-state', room);
    });
  });

  // Log périodique des statistiques
  setInterval(() => {
    const roomCount = gameManager.getRoomCount();
    const clientCount = io.engine.clientsCount;
    console.log(`📊 Stats: ${roomCount} room(s) active(s), ${clientCount} client(s) connecté(s)`);
  }, 60000); // Toutes les 60 secondes
}
