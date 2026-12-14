import { useState, useEffect } from 'react';
import { io } from 'socket.io-client';
import HomePage from './components/HomePage';
import GameRoom from './components/GameRoom';
import GamePlay from './components/GamePlay';
import AudioControls from './components/ui/AudioControls';
import ThemePicker from './components/ui/ThemePicker';
import useSound from './hooks/useSound';
import useMusic from './hooks/useMusic';
import useTheme from './hooks/useTheme';

// URL du serveur backend - utilise VITE_BACKEND_URL en production ou localhost en dev
const SOCKET_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3000';

function App() {
  const [socket, setSocket] = useState(null);
  const [currentRoom, setCurrentRoom] = useState(null);
  const [playerName, setPlayerName] = useState('');
  const [connectionStatus, setConnectionStatus] = useState('disconnected');

  // Audio + thème (globaux)
  const sound = useSound();
  const music = useMusic();
  useTheme(); // applique data-theme sur <html>

  // Démarrer la musique dès qu'une interaction utilisateur a eu lieu (geste requis par les navigateurs)
  useEffect(() => {
    const kick = () => {
      if (!music.muted) music.start();
      window.removeEventListener('pointerdown', kick);
      window.removeEventListener('keydown', kick);
    };
    window.addEventListener('pointerdown', kick);
    window.addEventListener('keydown', kick);
    return () => {
      window.removeEventListener('pointerdown', kick);
      window.removeEventListener('keydown', kick);
    };
  }, [music]);

  // Initialiser la connexion Socket.IO au montage du composant
  useEffect(() => {
    const newSocket = io(SOCKET_URL, {
      autoConnect: true
    });

    newSocket.on('connect', () => {
      console.log('✅ Connecté au serveur');
      setConnectionStatus('connected');
    });

    newSocket.on('disconnect', () => {
      console.log('❌ Déconnecté du serveur');
      setConnectionStatus('disconnected');
    });

    newSocket.on('connect_error', (error) => {
      console.error('❌ Erreur de connexion:', error);
      setConnectionStatus('error');
    });

    setSocket(newSocket);

    // Nettoyage à la fermeture du composant
    return () => {
      newSocket.close();
    };
  }, []);

  // Écouter les événements de jeu pour mettre à jour la room
  useEffect(() => {
    if (!socket) return;

    const handleRoomUpdated = (updatedRoom) => {
      setCurrentRoom(updatedRoom);
    };

    const handleGameStarted = ({ room }) => {
      setCurrentRoom(room);
    };

    const handleGameReset = ({ room }) => {
      setCurrentRoom(room);
    };

    socket.on('room-updated', handleRoomUpdated);
    socket.on('game-started', handleGameStarted);
    socket.on('game-reset', handleGameReset);

    return () => {
      socket.off('room-updated', handleRoomUpdated);
      socket.off('game-started', handleGameStarted);
      socket.off('game-reset', handleGameReset);
    };
  }, [socket]);

  // Gestion de la création d'une room
  const handleCreateRoom = (name, options = {}) => {
    if (!socket || !name) return;

    setPlayerName(name);

    socket.emit('create-room', {
      playerName: name,
      isPrivate: options.isPrivate || false,
      gameMode: options.gameMode || 'ffa'
    });

    socket.once('room-created', ({ roomCode, room }) => {
      console.log('🎮 Room créée:', roomCode);
      setCurrentRoom(room);
    });
  };

  // Gestion de la jonction à une room
  const handleJoinRoom = (code, name) => {
    if (!socket || !code || !name) return;

    setPlayerName(name);

    socket.emit('join-room', {
      roomCode: code.toUpperCase(),
      playerName: name
    });

    socket.once('room-joined', ({ roomCode, room }) => {
      console.log('🎮 Room rejointe:', roomCode);
      setCurrentRoom(room);
    });

    socket.once('join-room-error', ({ message }) => {
      alert(message);
    });
  };

  // Gestion de la sortie d'une room
  const handleLeaveRoom = () => {
    if (!socket || !currentRoom) return;

    const roomCode = currentRoom.code;

    // Réinitialiser l'état immédiatement (optimistic update)
    setCurrentRoom(null);
    setPlayerName('');

    // Envoyer la notification au serveur
    socket.emit('leave-room', { roomCode });

    console.log('👋 Room quittée');
  };

  return (
    <div className="min-h-screen">
      {/* Contrôles flottants : thème + audio */}
      <ThemePicker />
      <AudioControls sound={sound} music={music} />

      {/* Indicateur de connexion (déplacé en haut à gauche pour libérer la droite) */}
      <div className="fixed top-4 left-4 z-30">
        <div className={`px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 shadow-lg ${
          connectionStatus === 'connected'
            ? 'bg-green-100 text-green-800'
            : connectionStatus === 'error'
            ? 'bg-red-100 text-red-800'
            : 'bg-yellow-100 text-yellow-800'
        }`}>
          <div className={`w-2 h-2 rounded-full ${
            connectionStatus === 'connected'
              ? 'bg-green-500'
              : connectionStatus === 'error'
              ? 'bg-red-500'
              : 'bg-yellow-500'
          }`} />
          {connectionStatus === 'connected' ? 'Connecté' :
           connectionStatus === 'error' ? 'Erreur' : 'Connexion...'}
        </div>
      </div>

      {/* Affichage conditionnel : Page d'accueil, Room ou Jeu */}
      {!currentRoom ? (
        <HomePage
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          isConnected={connectionStatus === 'connected'}
          socket={socket}
        />
      ) : currentRoom.gameState === 'waiting' ? (
        <GameRoom
          room={currentRoom}
          socket={socket}
          playerName={playerName}
          onLeaveRoom={handleLeaveRoom}
        />
      ) : (
        <GamePlay
          room={currentRoom}
          socket={socket}
          playerName={playerName}
          onLeaveRoom={handleLeaveRoom}
        />
      )}
    </div>
  );
}

export default App;
