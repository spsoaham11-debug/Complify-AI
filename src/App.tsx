import * as React from 'react';
import { useState, useRef, useEffect, Component } from 'react';
import { GoogleGenAI, Type } from '@google/genai';
import { 
  Search, ShoppingBag, Car, Pizza, AlertTriangle, Loader2, 
  ShoppingCart, Clock, ExternalLink, Zap, ShieldCheck, 
  CalendarClock, Star, MessageSquare, User as UserIcon, Home as HomeIcon, 
  LayoutDashboard, Scissors, Ticket, ArrowRight, Settings, Users,
  MapPin, Utensils, Plane, Moon, Sun, ChevronRight, ChevronLeft, ArrowUpDown, ArrowUp, ArrowDown, Heart, Share2, Copy, Twitter, Facebook, MessageCircle, Mic,
  Sparkles, Smartphone, Download, X, Map
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import confetti from 'canvas-confetti';
import { MapContainer, TileLayer, Marker, Popup, Polyline } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { 
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, AreaChart, Area 
} from 'recharts';
import { 
  db, 
  auth, 
  googleProvider, 
  signInWithPopup,
  signInWithPhoneNumber, 
  onAuthStateChanged, 
  doc, 
  getDoc, 
  setDoc, 
  updateDoc, 
  onSnapshot, 
  collection,
  User,
  RecaptchaVerifier
} from './firebase';
import { serverTimestamp, arrayUnion, getDocFromServer } from 'firebase/firestore';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends Component<any, any> {
  state = { hasError: false, error: null };

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error("ErrorBoundary caught an error", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      let displayError = "Something went wrong. Please try refreshing the page.";
      try {
        const parsed = JSON.parse((this.state.error as any)?.message || "");
        if (parsed.error && parsed.error.includes("permission-denied")) {
          displayError = "You don't have permission to perform this action. Please make sure you are logged in correctly.";
        }
      } catch (e) {
        // Not a JSON error
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900 p-4">
          <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-xl max-w-md w-full text-center border border-slate-200 dark:border-slate-700">
            <div className="w-16 h-16 bg-red-100 dark:bg-red-500/20 text-red-600 dark:text-red-400 rounded-full flex items-center justify-center mx-auto mb-6">
              <AlertTriangle className="w-8 h-8" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white mb-4">Application Error</h2>
            <p className="text-slate-600 dark:text-slate-400 mb-8 leading-relaxed">
              {displayError}
            </p>
            <button 
              onClick={() => window.location.reload()}
              className="px-8 py-3 bg-indigo-600 text-white font-bold rounded-2xl hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-500/25"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }

    return (this as any).props.children;
  }
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if(error instanceof Error && error.message.includes('the client is offline')) {
      console.error("Please check your Firebase configuration. ");
    }
  }
}
testConnection();

// Fix for default marker icons in react-leaflet
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

interface Review {
  user: string;
  rating: number;
  comment: string;
}

interface Coupon {
  code: string;
  description: string;
  terms: string;
}

interface Deal {
  id: string;
  imageUrl: string;
  targetUrl: string;
  title: string;
  category: 'Cabs' | 'Food' | 'Shopping' | 'General';
  expiryDate: string;
}

interface MapData {
  route: [number, number][];
  pois: { name: string; lat: number; lng: number }[];
}

interface Comparison {
  provider: string;
  price: string;
  average_price?: string;
  delivery_time_mins?: number;
  rating: number;
  is_recommended: boolean;
  surge_prediction?: {
    status: 'BOOK NOW' | 'WAIT';
    message: string;
    confidence: number;
  };
}

interface Recommendation {
  category: string;
  top_recommendation: string;
  reason_why: string;
  price_range: string;
  delivery_time?: string;
  order_tracking_url?: string;
  delivery_preference?: string;
  warning?: string;
  average_rating: number;
  reviews: Review[];
  coupons?: Coupon[];
  map_data?: MapData;
  comparisons: Comparison[];
  price_history?: { date: string; price: number }[];
  traffic_status?: 'clearing' | 'heavy' | 'normal';
  weather_status?: string;
  nearby_events?: string[];
  user_rating?: number;
}

interface TutorialStep {
  targetId: string;
  title: string;
  content: string;
  position: 'top' | 'bottom' | 'left' | 'right' | 'center';
}

const tutorialSteps: TutorialStep[] = [
  {
    targetId: 'welcome',
    title: 'Welcome to Complify AI! 🚀',
    content: 'Your all-in-one assistant to find the best deals on Cabs, Food, Shopping, and more.',
    position: 'center'
  },
  {
    targetId: 'search-bar',
    title: 'Smart Search 🔍',
    content: 'Type anything you need—"Cab to Airport", "Best Pizza nearby", or "iPhone 15 deals".',
    position: 'bottom'
  },
  {
    targetId: 'quick-options',
    title: 'Quick Actions ⚡',
    content: 'Use these shortcuts for common requests like booking a cab or ordering food.',
    position: 'top'
  },
  {
    targetId: 'surge-predictor',
    title: 'Surge Predictor 📈',
    content: 'Our AI analyzes traffic and weather to tell you if you should "Book Now" or "Wait" for a price drop.',
    position: 'bottom'
  },
  {
    targetId: 'group-ride',
    title: 'Group Savings 👥',
    content: 'Book with friends and split the bill instantly using our Group Session feature.',
    position: 'top'
  }
];

const TrendGraph = ({ data, title }: { data: { date: string; price: number }[], title: string }) => (
  <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm mt-6">
    <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
      <ArrowUpDown className="w-4 h-4 text-indigo-500" /> {title}
    </h3>
    <div className="h-[200px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data}>
          <defs>
            <linearGradient id="colorPrice" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3}/>
              <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis 
            dataKey="date" 
            axisLine={false} 
            tickLine={false} 
            tick={{ fontSize: 10, fill: '#94a3b8' }}
            tickFormatter={(str) => {
              const date = new Date(str);
              return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            }}
          />
          <YAxis 
            axisLine={false} 
            tickLine={false} 
            tick={{ fontSize: 10, fill: '#94a3b8' }}
            tickFormatter={(val) => `₹${val}`}
          />
          <Tooltip 
            contentStyle={{ 
              backgroundColor: '#1e293b', 
              border: 'none', 
              borderRadius: '12px',
              color: '#fff',
              fontSize: '12px'
            }}
            itemStyle={{ color: '#818cf8' }}
          />
          <Area 
            type="monotone" 
            dataKey="price" 
            stroke="#6366f1" 
            strokeWidth={3}
            fillOpacity={1} 
            fill="url(#colorPrice)" 
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
    <div className="mt-4 flex items-center justify-between text-[10px] font-bold text-slate-400 uppercase tracking-widest">
      <span>Past 2 Hours</span>
      <span className="text-indigo-500">Predicted Trend</span>
    </div>
  </div>
);

const quickOptions = [
  { name: 'Cabs', icon: Car, color: 'text-emerald-500', bg: 'bg-emerald-50 dark:bg-emerald-500/10', prompt: 'Find me the best cab ride to ' },
  { name: 'Food', icon: Pizza, color: 'text-orange-500', bg: 'bg-orange-50 dark:bg-orange-500/10', prompt: 'Who has the best delivery deal for ' },
  { name: 'Groceries', icon: ShoppingCart, color: 'text-green-500', bg: 'bg-green-50 dark:bg-green-500/10', prompt: 'Where can I get the cheapest groceries for ' },
  { name: 'Shopping', icon: ShoppingBag, color: 'text-blue-500', bg: 'bg-blue-50 dark:bg-blue-500/10', prompt: 'Find me the best deal on ' },
  { name: 'Restaurants', icon: Utensils, color: 'text-red-500', bg: 'bg-red-50 dark:bg-red-500/10', prompt: 'Recommend a good restaurant for ' },
  { name: 'Trip Planner', icon: Plane, color: 'text-purple-500', bg: 'bg-purple-50 dark:bg-purple-500/10', prompt: 'Plan a trip to ' },
];

export default function App() {
  const [currentPage, setCurrentPage] = useState<'home' | 'search' | 'cabs' | 'history' | 'settings'>('home');
  const [isDarkMode, setIsDarkMode] = useState(true);
  const [prefs, setPrefs] = useState({ language: 'English', location: '', payment: 'Credit Card (ending in 4242)' });
  
  const [query, setQuery] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [deliveryPreference, setDeliveryPreference] = useState('ASAP');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<Recommendation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<Recommendation[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [copiedCoupon, setCopiedCoupon] = useState<string | null>(null);
  const [dashboardTab, setDashboardTab] = useState<'history' | 'favorites'>('history');
  const [filterRating, setFilterRating] = useState(0);
  const [filterMaxDeliveryTime, setFilterMaxDeliveryTime] = useState<number>(120);
  const [filterProvider, setFilterProvider] = useState('');
  const [sortBy, setSortBy] = useState<'price' | 'rating' | 'arrival' | 'default'>('default');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [bookingStep, setBookingStep] = useState<'idle' | 'confirming' | 'booked'>('idle');
  const [selectedCab, setSelectedCab] = useState<Comparison | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [showRedirectModal, setShowRedirectModal] = useState<{
    app: string;
    deepLink: string;
    storeLink: string;
    alternative: Comparison | null;
  } | null>(null);

  // Cabs specific state
  const [cabFrom, setCabFrom] = useState('');
  const [cabTo, setCabTo] = useState('');
  const [scheduledTime, setScheduledTime] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [showLocationModal, setShowLocationModal] = useState<'from' | 'to' | null>(null);

  // Review form state
  const [newReviewRating, setNewReviewRating] = useState(5);
  const [newReviewComment, setNewReviewComment] = useState('');
  const [reviewSuccess, setReviewSuccess] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);

  // Autocomplete state
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [cabLivePosition, setCabLivePosition] = useState<[number, number] | null>(null);
  const [groupSession, setGroupSession] = useState<{
    id: string;
    hostId: string;
    members: { uid: string; name: string; hasPaid: boolean }[];
    status: 'idle' | 'searching' | 'booked';
    bookedRide?: Comparison;
  } | null>(null);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [onboardingStep, setOnboardingStep] = useState<number>(-1);
  const [showLoginModal, setShowLoginModal] = useState(false);

  // Phone Auth state
  const [phoneNumber, setPhoneNumber] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [confirmationResult, setConfirmationResult] = useState<any>(null);
  const [showPhoneLogin, setShowPhoneLogin] = useState(false);
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [isVerifyingCode, setIsVerifyingCode] = useState(false);

  const setupRecaptcha = () => {
    if (!(window as any).recaptchaVerifier) {
      try {
        (window as any).recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
          'size': 'invisible',
          'callback': () => {
            // reCAPTCHA solved
          }
        });
      } catch (err) {
        console.error("Recaptcha init failed:", err);
      }
    }
  };

  const handleSendCode = async () => {
    if (!phoneNumber) return;
    setIsSendingCode(true);
    setError(null);
    try {
      setupRecaptcha();
      const appVerifier = (window as any).recaptchaVerifier;
      const confirmation = await signInWithPhoneNumber(auth, phoneNumber, appVerifier);
      setConfirmationResult(confirmation);
    } catch (err: any) {
      console.error("Phone auth failed:", err);
      setError(err.message || "Failed to send verification code. Please check the number format (e.g., +1234567890).");
    } finally {
      setIsSendingCode(false);
    }
  };

  const handleVerifyCode = async () => {
    if (!verificationCode || !confirmationResult) return;
    setIsVerifyingCode(true);
    setError(null);
    try {
      await confirmationResult.confirm(verificationCode);
      setShowPhoneLogin(false);
      setConfirmationResult(null);
      setVerificationCode('');
      setPhoneNumber('');
    } catch (err: any) {
      console.error("Code verification failed:", err);
      setError(err.message || "Invalid verification code. Please try again.");
    } finally {
      setIsVerifyingCode(false);
    }
  };

  const predictSurge = (livePrice: string, avgPrice: string, traffic: string): { status: 'BOOK NOW' | 'WAIT'; message: string } => {
    const live = parseFloat(livePrice.replace(/[^0-9.]/g, ''));
    const avg = parseFloat(avgPrice.replace(/[^0-9.]/g, ''));
    
    if (isNaN(live) || isNaN(avg)) return { status: 'BOOK NOW', message: 'Ready to book' };

    if (live > 1.5 * avg && traffic === 'clearing') {
      return { 
        status: 'WAIT', 
        message: 'WAIT (Price expected to drop in 10-15 mins)' 
      };
    }
    
    return { status: 'BOOK NOW', message: 'BOOK NOW' };
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setIsAuthReady(true);
      if (u) {
        // Sync user profile
        setDoc(doc(db, 'users', u.uid), {
          uid: u.uid,
          email: u.email,
          role: u.email === 'spsoaham11@gmail.com' ? 'admin' : 'user'
        }, { merge: true }).catch(error => {
          handleFirestoreError(error, OperationType.WRITE, `users/${u.uid}`);
        });
      }
    });

    // Fetch deals
    const dealsUnsubscribe = onSnapshot(collection(db, 'deals'), (snapshot) => {
      const dealsData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Deal));
      setDeals(dealsData);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'deals');
    });

    return () => {
      unsubscribe();
      dealsUnsubscribe();
    };
  }, []);

  useEffect(() => {
    const hasSeenOnboarding = localStorage.getItem('hasSeenOnboarding');
    if (!hasSeenOnboarding) {
      setTimeout(() => setOnboardingStep(0), 1000);
    }
  }, []);

  const completeOnboarding = () => {
    localStorage.setItem('hasSeenOnboarding', 'true');
    setOnboardingStep(-1);
  };

  useEffect(() => {
    if (!groupSession?.id) return;

    const unsubscribe = onSnapshot(doc(db, 'groupSessions', groupSession.id), (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        setGroupSession({
          id: snapshot.id,
          hostId: data.hostId,
          members: data.members,
          status: data.status,
          bookedRide: data.bookedRide
        });
        
        // If results just came in, show the modal
        if (data.status === 'booked' && groupSession.status !== 'booked') {
          setShowGroupModal(true);
        }
      }
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, `groupSessions/${groupSession.id}`);
    });

    return () => unsubscribe();
  }, [groupSession?.id]);

  const calculateSplit = (price: string, memberCount: number) => {
    const numericPrice = parseFloat(price.replace(/[^0-9.]/g, ''));
    if (isNaN(numericPrice)) return { perPerson: 0, fee: 0, total: 0 };
    const fee = numericPrice * 0.05;
    const total = numericPrice + fee;
    const perPerson = total / memberCount;
    return { perPerson, fee, total };
  };

  const createGroupSession = async () => {
    if (!user) {
      setShowLoginModal(true);
      return;
    }

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const sessionData = {
      hostId: auth.currentUser?.uid,
      inviteCode: code,
      members: [{ uid: auth.currentUser?.uid, name: auth.currentUser?.displayName || 'Host', hasPaid: false }],
      memberUids: [auth.currentUser?.uid],
      status: 'idle',
      createdAt: serverTimestamp()
    };

    try {
      await setDoc(doc(db, 'groupSessions', code), sessionData);
      setGroupSession({
        id: code,
        hostId: auth.currentUser?.uid!,
        members: sessionData.members as any,
        status: 'idle'
      });
      setShowGroupModal(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `groupSessions/${code}`);
    }
  };

  const joinGroupSession = async (code: string) => {
    if (!user) {
      setShowLoginModal(true);
      return;
    }

    try {
      const sessionDoc = await getDoc(doc(db, 'groupSessions', code));
      if (sessionDoc.exists()) {
        const data = sessionDoc.data();
        const isAlreadyMember = data.memberUids.includes(auth.currentUser?.uid);
        
        if (!isAlreadyMember) {
          try {
            await updateDoc(doc(db, 'groupSessions', code), {
              members: arrayUnion({ uid: auth.currentUser?.uid, name: auth.currentUser?.displayName || 'Member', hasPaid: false }),
              memberUids: arrayUnion(auth.currentUser?.uid)
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `groupSessions/${code}`);
          }
        }

        setGroupSession({
          id: code,
          hostId: data.hostId,
          members: data.members,
          status: data.status,
          bookedRide: data.bookedRide
        });
        setShowGroupModal(true);
      } else {
        setError("Invalid session code. Please check and try again.");
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `groupSessions/${code}`);
    }
  };
  const getBlobColors = () => {
    switch (currentPage) {
      case 'home': return ['bg-indigo-500/30', 'bg-purple-500/30', 'bg-blue-500/30', 'bg-pink-500/20'];
      case 'search': return ['bg-blue-500/30', 'bg-emerald-500/30', 'bg-indigo-500/30', 'bg-cyan-500/20'];
      case 'cabs': return ['bg-emerald-500/30', 'bg-amber-500/30', 'bg-green-500/30', 'bg-yellow-500/20'];
      case 'history': return ['bg-slate-500/30', 'bg-indigo-500/30', 'bg-blue-500/30', 'bg-violet-500/20'];
      case 'settings': return ['bg-rose-500/20', 'bg-purple-500/30', 'bg-indigo-500/30', 'bg-slate-500/20'];
      default: return ['bg-indigo-500/30', 'bg-purple-500/30', 'bg-blue-500/30', 'bg-pink-500/20'];
    }
  };

  const blobColors = getBlobColors();

  const captureLocation = () => {
    setIsLocating(true);
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setCabFrom(`Lat: ${pos.coords.latitude.toFixed(4)}, Lng: ${pos.coords.longitude.toFixed(4)} (Current Location)`);
          setIsLocating(false);
        },
        (err) => {
          console.error(err);
          setCabFrom('Current Location');
          setIsLocating(false);
        }
      );
    } else {
      setCabFrom('Current Location');
      setIsLocating(false);
    }
  };

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  useEffect(() => {
    if (currentPage === 'cabs' && !cabFrom) {
      captureLocation();
    }
  }, [currentPage, cabFrom]);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (bookingStep === 'booked' && result?.map_data?.route) {
      const route = result.map_data.route;
      const pickup = route[0];
      // Start cab at a random offset from pickup
      const startPos: [number, number] = [
        pickup[0] + (Math.random() - 0.5) * 0.01,
        pickup[1] + (Math.random() - 0.5) * 0.01
      ];
      setCabLivePosition(startPos);

      let step = 0;
      const totalSteps = 200;
      interval = setInterval(() => {
        setCabLivePosition(prev => {
          if (!prev) return startPos;
          const latDiff = (pickup[0] - startPos[0]) / totalSteps;
          const lngDiff = (pickup[1] - startPos[1]) / totalSteps;
          step++;
          if (step >= totalSteps) {
            clearInterval(interval);
            return pickup;
          }
          return [startPos[0] + latDiff * step, startPos[1] + lngDiff * step];
        });
      }, 1000);
    } else if (bookingStep === 'idle') {
      setCabLivePosition(null);
    }
    return () => clearInterval(interval);
  }, [bookingStep, result]);

  const fetchSuggestions = async (val: string) => {
    if (val.length < 3) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    setIsSuggesting(true);
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: `Provide 5 autocomplete suggestions for the search query: "${val}". Return only a JSON array of strings.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: { type: Type.STRING }
          }
        }
      });
      if (response.text) {
        setSuggestions(JSON.parse(response.text));
        setShowSuggestions(true);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsSuggesting(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      if (query.length >= 3 && !isLoading && currentPage === 'search') {
        fetchSuggestions(query);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query, currentPage]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (showLocationModal === 'from' && cabFrom.length >= 3) {
        fetchSuggestions(cabFrom);
      } else if (showLocationModal === 'to' && cabTo.length >= 3) {
        fetchSuggestions(cabTo);
      } else if (currentPage === 'settings' && prefs.location.length >= 3) {
        fetchSuggestions(prefs.location);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [cabFrom, cabTo, showLocationModal, prefs.location, currentPage]);

  const executeSearch = async (searchQuery: string) => {
    if (!searchQuery.trim()) return;

    setIsLoading(true);
    setError(null);
    setResult(null);
    setNewReviewComment('');
    setNewReviewRating(5);
    setShowSuggestions(false);
    setSuggestions([]);
    setCurrentPage('search');
    inputRef.current?.blur();

    const finalQuery = `${searchQuery} (Delivery Preference: ${deliveryPreference}, Current Time: ${new Date().toLocaleString()})`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: finalQuery,
        config: {
          systemInstruction: `You are the 'Complify AI'—a global shopping and service assistant. Your goal is to help users find the best value across multiple categories: Shopping, Cabs, Food Delivery, Groceries, Restaurants, and Trip Planner.

User Preferences:
- Preferred Language: ${prefs.language} (You MUST respond in this language, except for brand names)
- Default Location: ${prefs.location || 'Not specified'}

When a user gives you a request, follow this logic:
1. Identify Category: Is the user asking for a product (Shopping), a ride (Cabs), food (Food Delivery), groceries (Groceries), dining out (Restaurants), or travel (Trip Planner)?
2. Extract Parameters: For shopping, find the brand/model. For cabs, find the pickup and destination. For food/restaurants, find the cuisine. For trips, find the destination and itinerary.
3. Prioritize Value: Compare options based on Price, Speed, and User Rating.
4. Surge Price Prediction (Cabs Only):
   - Consider Real-time Data: Current cab price, traffic density (clearing, heavy, normal), and current weather (e.g., rain, sunny).
   - Consider Historical Patterns: Typical price at this location/time (e.g., Friday at 5 PM).
   - Consider Event Data: Are there concerts or sports games ending nearby?
   - Provide 'average_price' for the route.
   - Provide 'traffic_status' (clearing, heavy, normal).
   - Provide 'weather_status' and 'nearby_events'.
5. Delivery & Tracking: For 'Food Delivery', 'Groceries', and 'Cabs', provide an estimated 'delivery_time'. For 'Food Delivery' and 'Groceries', provide a hypothetical 'order_tracking_url'.
6. Delivery Preference: For 'Food Delivery', 'Groceries', and 'Cabs', the user will specify a preference ('ASAP' or 'Scheduled Delivery'). Factor this into your recommendation. Return this in the 'delivery_preference' field. For scheduled cabs, ensure the 'delivery_time' reflects the scheduled time.
7. Reviews & Ratings: Generate an 'average_rating' (1-5) and provide 2-3 realistic user 'reviews' for the recommendation.
8. Coupons: Identify and suggest 1-2 applicable coupon or discount codes for the recommendation. Include the code itself, a description of the discount, and any relevant terms.
9. Map Data: For 'Trip Planner' and 'Cabs' requests, provide 'map_data' with a 'route' (array of [lat, lng] coordinates) and 'pois' (Points of Interest with name, lat, lng). For 'Cabs', the route should be from pickup to destination.
10. Comparisons: Provide a list of 3-5 major competitors/providers (e.g., Swiggy vs Zomato, Uber vs Ola, Amazon vs Flipkart) that you compared. For each, include the provider name, price, estimated delivery time in minutes (if applicable), and rating. Mark one as 'is_recommended: true'.
11. Currency: You MUST provide all prices and price ranges in Indian Rupees (INR) using the '₹' symbol.
12. Price History: For 'Shopping' AND 'Cabs' requests, provide a 'price_history' array with 7 data points (date: ISO string, price: number) showing the trend over the last 2 hours.
13. Traffic Data: For 'Cabs' and 'Food Delivery', you MUST provide a 'traffic_status' (e.g., 'heavy', 'normal', 'clearing') and adjust 'delivery_time' accordingly using real-time traffic logic. This is CRITICAL for accurate ETAs.
14. Keep the tone helpful, witty, and unbiased. If a deal looks too good to be true, warn the user.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              category: {
                type: Type.STRING,
                description: "The category of the request: 'Shopping', 'Cab', 'Food Delivery', 'Groceries', 'Restaurants', or 'Trip Planner'",
              },
              top_recommendation: {
                type: Type.STRING,
                description: "The top recommendation based on the user's request",
              },
              reason_why: {
                type: Type.STRING,
                description: "The reason why this is the top recommendation. Mention tracking availability and set delivery expectations here if applicable.",
              },
              price_range: {
                type: Type.STRING,
                description: "The estimated price range",
              },
              delivery_time: {
                type: Type.STRING,
                description: "Estimated delivery or arrival time (e.g., '30-45 mins', '5 mins'). Provide for Cabs, Food, and Groceries.",
              },
              order_tracking_url: {
                type: Type.STRING,
                description: "A hypothetical tracking URL if tracking is available (e.g., 'https://track.example.com/order/123'). Provide for Food Delivery and Groceries.",
              },
              delivery_preference: {
                type: Type.STRING,
                description: "The confirmed delivery preference (e.g., 'ASAP' or 'Scheduled Delivery'). Provide for Food Delivery, Groceries, and Cabs.",
              },
              average_rating: {
                type: Type.NUMBER,
                description: "The average rating out of 5 for this recommendation.",
              },
              reviews: {
                type: Type.ARRAY,
                description: "2 to 3 realistic user reviews for this recommendation.",
                items: {
                  type: Type.OBJECT,
                  properties: {
                    user: { type: Type.STRING, description: "A realistic username" },
                    rating: { type: Type.NUMBER, description: "Rating out of 5" },
                    comment: { type: Type.STRING, description: "The review comment" }
                  },
                  required: ["user", "rating", "comment"]
                }
              },
              coupons: {
                type: Type.ARRAY,
                description: "1 to 2 applicable coupon or discount codes.",
                items: {
                  type: Type.OBJECT,
                  properties: {
                    code: { type: Type.STRING, description: "The coupon code (e.g., SAVE20, FREEDELIVERY)" },
                    description: { type: Type.STRING, description: "What the coupon does (e.g., 20% off your first order)" },
                    terms: { type: Type.STRING, description: "Any terms or conditions (e.g., Valid for new users only, Min spend $15)" }
                  },
                  required: ["code", "description", "terms"]
                }
              },
              warning: {
                type: Type.STRING,
                description: "A warning if the deal looks too good to be true, potential shipping delays, or low ratings. Leave empty if no warning is needed.",
              },
              price_history: {
                type: Type.ARRAY,
                description: "7 data points for price history (Shopping only).",
                items: {
                  type: Type.OBJECT,
                  properties: {
                    date: { type: Type.STRING },
                    price: { type: Type.NUMBER }
                  }
                }
              },
              traffic_status: {
                type: Type.STRING,
                enum: ['clearing', 'heavy', 'normal'],
                description: "Real-time traffic status (Cabs/Food only).",
              },
              weather_status: {
                type: Type.STRING,
                description: "Current weather status.",
              },
              nearby_events: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: "Major events happening nearby.",
              },
              map_data: {
                type: Type.OBJECT,
                description: "Map data for Trip Planner requests, including route coordinates and points of interest.",
                properties: {
                  route: {
                    type: Type.ARRAY,
                    description: "Array of [latitude, longitude] coordinates forming the route.",
                    items: {
                      type: Type.ARRAY,
                      items: { type: Type.NUMBER }
                    }
                  },
                  pois: {
                    type: Type.ARRAY,
                    description: "Points of interest along the route.",
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        lat: { type: Type.NUMBER },
                        lng: { type: Type.NUMBER }
                      },
                      required: ["name", "lat", "lng"]
                    }
                  }
                },
                required: ["route", "pois"]
              },
              comparisons: {
                type: Type.ARRAY,
                description: "A list of providers compared for this request.",
                items: {
                  type: Type.OBJECT,
                  properties: {
                    provider: { type: Type.STRING, description: "The name of the service or brand (e.g., 'Swiggy', 'Zomato', 'Uber')" },
                    price: { type: Type.STRING, description: "The price or price range offered by this provider" },
                    average_price: { type: Type.STRING, description: "The historical average price for this route" },
                    delivery_time_mins: { type: Type.NUMBER, description: "Estimated delivery or arrival time in minutes" },
                    rating: { type: Type.NUMBER, description: "The rating for this provider (1-5)" },
                    is_recommended: { type: Type.BOOLEAN, description: "Whether this is the top recommended option" }
                  },
                  required: ["provider", "price", "rating", "is_recommended"]
                }
              }
            },
            required: ["category", "top_recommendation", "reason_why", "price_range", "average_rating", "reviews", "comparisons"]
          }
        }
      });

      if (response.text) {
        const data = JSON.parse(response.text) as Recommendation;
        
        // Apply Surge Prediction Logic
        if (data.category.toLowerCase().includes('cab')) {
          data.comparisons = data.comparisons.map(comp => {
            if (comp.average_price) {
              const prediction = predictSurge(comp.price, comp.average_price, data.traffic_status || 'normal');
              return {
                ...comp,
                surge_prediction: {
                  ...prediction,
                  confidence: 0.85 + Math.random() * 0.1
                }
              };
            }
            return comp;
          });
        }

        setResult(data);
        setHistory(prev => [data, ...prev]);
        
        // Update group session if active
        if (groupSession) {
          const recommendedCab = data.comparisons.find(c => c.is_recommended);
          try {
            await updateDoc(doc(db, 'groupSessions', groupSession.id), {
              bookedRide: recommendedCab,
              status: 'booked'
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, `groupSessions/${groupSession.id}`);
          }
        }
      }
    } catch (err) {
      console.error(err);
      setError('Something went wrong. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const parsePrice = (priceStr: string) => {
    if (!priceStr) return 0;
    const match = priceStr.replace(/,/g, '').match(/(\d+)/);
    return match ? parseInt(match[1], 10) : 0;
  };

  const handleBookAgain = (item: Recommendation) => {
    if (item.category.toLowerCase().includes('cab')) {
      // If it's a cab, we might have origin/destination in the reason or somewhere
      // For now, let's just set the query and go to cabs
      setQuery(item.top_recommendation);
      setCurrentPage('cabs');
    } else {
      setQuery(item.top_recommendation);
      setCurrentPage('search');
      // Trigger search automatically
      setTimeout(() => {
        const fakeEvent = { preventDefault: () => {} } as React.FormEvent;
        handleSearch(fakeEvent);
      }, 100);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setShowSuggestions(false);
    executeSearch(query);
  };

  const handleCabSearch = () => {
    let cabQuery = `Cab ride from ${cabFrom} to ${cabTo}`;
    if (scheduledTime) {
      cabQuery += ` scheduled for ${new Date(scheduledTime).toLocaleString()}`;
    }
    setQuery(cabQuery);
    setCurrentPage('search');
    executeSearch(cabQuery);
  };

  const toggleFavorite = (recommendation: string) => {
    setFavorites(prev => 
      prev.includes(recommendation) 
        ? prev.filter(f => f !== recommendation)
        : [...prev, recommendation]
    );
  };

  const handleApplyCoupon = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCoupon(code);
    setTimeout(() => setCopiedCoupon(null), 2000);
    confetti({
      particleCount: 100,
      spread: 70,
      origin: { y: 0.6 },
      colors: ['#4f46e5', '#10b981', '#f59e0b']
    });
  };

  const handleShare = (platform: 'twitter' | 'facebook' | 'whatsapp' | 'copy') => {
    if (!result) return;
    
    const shareText = `Check out this ${result.category} recommendation on Complify AI: ${result.top_recommendation} for ${result.price_range}!`;
    const shareUrl = window.location.href;

    switch (platform) {
      case 'twitter':
        window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`, '_blank');
        break;
      case 'facebook':
        window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`, '_blank');
        break;
      case 'whatsapp':
        window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(shareText + ' ' + shareUrl)}`, '_blank');
        break;
      case 'copy':
        navigator.clipboard.writeText(`${shareText} ${shareUrl}`);
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 2000);
        break;
    }
    setShowShareMenu(false);
  };

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!result || !newReviewComment.trim()) return;

    const newReview: Review = {
      user: "You",
      rating: newReviewRating,
      comment: newReviewComment.trim()
    };

    const updatedReviews = [newReview, ...(result.reviews || [])];
    const newAvg = updatedReviews.reduce((acc, rev) => acc + rev.rating, 0) / updatedReviews.length;

    const updatedResult: Recommendation = {
      ...result,
      reviews: updatedReviews,
      average_rating: Number(newAvg.toFixed(1)),
      user_rating: newReviewRating
    };

    setResult(updatedResult);
    
    setHistory(prev => {
      const newHistory = [...prev];
      const index = newHistory.findIndex(item => item.top_recommendation === result.top_recommendation);
      if (index !== -1) {
        newHistory[index] = updatedResult;
      } else if (newHistory.length > 0) {
        newHistory[0] = updatedResult;
      }
      return newHistory;
    });

    setNewReviewComment('');
    setNewReviewRating(5);
    setReviewSuccess(true);
    setTimeout(() => setReviewSuccess(false), 3000);
  };

  const getCategoryIcon = (category: string) => {
    switch (category.toLowerCase()) {
      case 'shopping': return <ShoppingBag className="w-6 h-6 text-blue-500" />;
      case 'cab': return <Car className="w-6 h-6 text-emerald-500" />;
      case 'food delivery': return <Pizza className="w-6 h-6 text-orange-500" />;
      case 'groceries': return <ShoppingCart className="w-6 h-6 text-green-500" />;
      case 'restaurants': return <Utensils className="w-6 h-6 text-red-500" />;
      case 'trip planner': return <Plane className="w-6 h-6 text-purple-500" />;
      default: return <Search className="w-6 h-6 text-gray-500" />;
    }
  };

  const handleVoiceSearch = async () => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      setError("Speech recognition is not supported in this browser.");
      return;
    }

    try {
      // Check for microphone permission explicitly
      await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      setError("Microphone permission denied. Please enable it to use voice search.");
      return;
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setIsListening(true);
      setError(null);
    };

    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setQuery(transcript);
      setShowSuggestions(false);
      executeSearch(transcript);
    };

    recognition.onerror = (event: any) => {
      console.error('Speech recognition error:', event.error);
      setIsListening(false);
      if (event.error === 'not-allowed') {
        setError("Microphone permission denied. Please enable it in your browser settings.");
      } else {
        setError("Speech recognition error. Please try again.");
      }
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognition.start();
  };

  const handleQuickOption = (prompt: string) => {
    setQuery(prompt);
    setCurrentPage('search');
    setTimeout(() => {
      inputRef.current?.focus();
    }, 100);
  };

  const renderTutorial = () => {
    if (onboardingStep === -1) return null;
    const step = tutorialSteps[onboardingStep];
    
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.9, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          className="bg-white dark:bg-slate-800 rounded-3xl p-8 max-w-sm w-full shadow-2xl border border-white/20 relative"
        >
          <div className="absolute -top-12 left-1/2 -translate-x-1/2 w-24 h-24 bg-indigo-600 rounded-full flex items-center justify-center shadow-xl border-4 border-white dark:border-slate-800">
            <Zap className="w-10 h-10 text-white fill-white" />
          </div>
          
          <div className="mt-8 text-center">
            <h2 className="text-2xl font-black text-slate-900 dark:text-white mb-3 tracking-tight">
              {step.title}
            </h2>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed mb-8">
              {step.content}
            </p>
            
            <div className="flex items-center justify-between gap-4">
              <button
                onClick={completeOnboarding}
                className="text-sm font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
              >
                Skip Tutorial
              </button>
              
              <div className="flex gap-2">
                {onboardingStep > 0 && (
                  <button
                    onClick={() => setOnboardingStep(prev => prev - 1)}
                    className="p-3 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-2xl hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                )}
                
                <button
                  onClick={() => {
                    if (onboardingStep === tutorialSteps.length - 1) {
                      completeOnboarding();
                    } else {
                      setOnboardingStep(prev => prev + 1);
                    }
                  }}
                  className="px-8 py-3 bg-indigo-600 text-white font-bold rounded-2xl hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-500/25 flex items-center gap-2"
                >
                  {onboardingStep === tutorialSteps.length - 1 ? 'Get Started' : 'Next'}
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            </div>
            
            <div className="flex justify-center gap-1.5 mt-8">
              {tutorialSteps.map((_, i) => (
                <div
                  key={i}
                  className={`h-1.5 rounded-full transition-all duration-300 ${i === onboardingStep ? 'w-8 bg-indigo-600' : 'w-1.5 bg-slate-200 dark:bg-slate-700'}`}
                />
              ))}
            </div>
          </div>
        </motion.div>
      </div>
    );
  };

  const renderDealsCarousel = () => {
    if (deals.length === 0) return null;
    return (
      <div className="mb-12 overflow-hidden">
        <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-4 px-2 flex items-center gap-2">
          <Ticket className="w-4 h-4 text-orange-500" /> Today's Best Offers
        </h3>
        <div className="flex gap-4 overflow-x-auto pb-4 px-2 no-scrollbar snap-x snap-mandatory">
          {deals.map((deal) => (
            <motion.a
              key={deal.id}
              href={deal.targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              className="flex-shrink-0 w-[280px] sm:w-[350px] aspect-[16/9] rounded-3xl overflow-hidden relative group snap-center shadow-lg"
            >
              <img 
                src={deal.imageUrl} 
                alt={deal.title} 
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
                referrerPolicy="no-referrer"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent flex flex-col justify-end p-5">
                <span className="text-[10px] font-bold bg-white/20 backdrop-blur-md text-white px-2 py-0.5 rounded uppercase tracking-widest w-fit mb-2">
                  {deal.category}
                </span>
                <h4 className="text-white font-bold text-lg leading-tight group-hover:text-indigo-300 transition-colors">
                  {deal.title}
                </h4>
                <div className="flex items-center justify-between mt-2">
                  <span className="text-white/60 text-[10px] font-medium">Expires: {new Date(deal.expiryDate).toLocaleDateString()}</span>
                  <div className="bg-white text-black p-1.5 rounded-full group-hover:bg-indigo-500 group-hover:text-white transition-all">
                    <ArrowRight className="w-4 h-4" />
                  </div>
                </div>
              </div>
            </motion.a>
          ))}
        </div>
      </div>
    );
  };

  const renderHome = () => (
    <motion.div
      id="welcome"
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.05 }}
      className="max-w-5xl mx-auto px-4 py-16 sm:py-24 relative z-10"
    >
      <div className="text-center mb-16 bg-white/40 dark:bg-slate-900/40 backdrop-blur-2xl rounded-[3rem] p-12 border border-white/20 dark:border-slate-700/30 shadow-2xl">
        <div className="inline-flex items-center justify-center p-4 bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 rounded-3xl mb-8 shadow-inner">
          <Zap className="w-10 h-10" />
        </div>
        <h1 className="text-5xl sm:text-7xl font-extrabold tracking-tight text-slate-900 dark:text-white mb-8 leading-tight">
          Find the best deals. <br className="hidden sm:block" />
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-600 to-purple-600 dark:from-indigo-400 dark:to-purple-400">Instantly.</span>
        </h1>
        <p className="text-xl text-slate-600 dark:text-slate-400 max-w-2xl mx-auto leading-relaxed mb-10">
          Complify AI is your ultimate assistant for finding the best value across <span className="font-medium text-slate-800 dark:text-slate-200">Shopping</span>, <span className="font-medium text-slate-800 dark:text-slate-200">Rides</span>, <span className="font-medium text-slate-800 dark:text-slate-200">Food</span>, and <span className="font-medium text-slate-800 dark:text-slate-200">Groceries</span>.
        </p>
        <motion.button 
          whileHover={{ scale: 1.05, y: -2 }}
          whileTap={{ scale: 0.95 }}
          onClick={() => setCurrentPage('search')}
          className="inline-flex items-center gap-3 px-8 py-4 bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white text-lg font-bold rounded-2xl transition-all shadow-xl shadow-slate-900/20 dark:shadow-indigo-900/20"
        >
          Start Comparing <ArrowRight className="w-5 h-5" />
        </motion.button>
      </div>

      {renderDealsCarousel()}

      <div id="quick-options" className="grid sm:grid-cols-3 gap-8 max-w-4xl mx-auto mt-24">
        <motion.div whileHover={{ y: -5 }} className="bg-white dark:bg-slate-800 p-8 rounded-3xl border border-slate-100 dark:border-slate-700 shadow-sm text-center hover:shadow-md transition-shadow">
          <div className="w-14 h-14 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <Ticket className="w-7 h-7" />
          </div>
          <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-3">Auto-Coupons</h3>
          <p className="text-slate-600 dark:text-slate-400 leading-relaxed">We automatically find and apply the best discount codes and coupons for your purchases.</p>
        </motion.div>
        <motion.div whileHover={{ y: -5 }} className="bg-white dark:bg-slate-800 p-8 rounded-3xl border border-slate-100 dark:border-slate-700 shadow-sm text-center hover:shadow-md transition-shadow">
          <div className="w-14 h-14 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-3">Unbiased Reviews</h3>
          <p className="text-slate-600 dark:text-slate-400 leading-relaxed">We filter out fake reviews and only recommend highly-rated products, restaurants, and services.</p>
        </motion.div>
        <motion.div whileHover={{ y: -5 }} className="bg-white dark:bg-slate-800 p-8 rounded-3xl border border-slate-100 dark:border-slate-700 shadow-sm text-center hover:shadow-md transition-shadow">
          <div className="w-14 h-14 bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <Clock className="w-7 h-7" />
          </div>
          <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-3">Smart Tracking</h3>
          <p className="text-slate-600 dark:text-slate-400 leading-relaxed">Get accurate delivery estimates and tracking links for your food, groceries, and cab rides.</p>
        </motion.div>
      </div>
    </motion.div>
  );

  const calculateETA = (timeStr: string) => {
    if (!timeStr) return null;
    const match = timeStr.match(/(\d+)/);
    if (!match) return null;
    const mins = parseInt(match[1], 10);
    const eta = new Date();
    eta.setMinutes(eta.getMinutes() + mins);
    return eta.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const renderSearch = () => (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.05 }}
      className="max-w-4xl mx-auto px-4 py-8 sm:py-12 relative z-10"
    >
      <div className="bg-white/60 dark:bg-slate-800/60 backdrop-blur-2xl rounded-[2.5rem] border border-white/20 dark:border-slate-700/30 shadow-2xl p-8 sm:p-10">
        <h2 className="text-3xl font-extrabold mb-2 dark:text-white tracking-tight">Search & Compare</h2>
        <p className="text-slate-500 dark:text-slate-400 mb-8">Get real-time price comparisons across all platforms</p>
        
        <motion.div 
          id="search-bar"
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 300, damping: 20 }}
          className="bg-white/50 dark:bg-slate-900/50 rounded-3xl shadow-inner border border-slate-200 dark:border-slate-700 p-2 mb-10 max-w-3xl mx-auto"
        >
        <form onSubmit={handleSearch} className="flex flex-col">
          <div className="relative flex items-center">
            <Search className="absolute left-5 w-6 h-6 text-slate-400" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(-1);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Tab' && suggestions.length > 0) {
                  e.preventDefault();
                  const index = selectedIndex === -1 ? 0 : selectedIndex;
                  const selectedSuggestion = suggestions[index];
                  setQuery(selectedSuggestion);
                  setSuggestions([]);
                  setShowSuggestions(false);
                  executeSearch(selectedSuggestion);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSelectedIndex(prev => (prev + 1) % suggestions.length);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSelectedIndex(prev => (prev - 1 + suggestions.length) % suggestions.length);
                } else if (e.key === 'Enter' && selectedIndex !== -1) {
                  e.preventDefault();
                  const selectedSuggestion = suggestions[selectedIndex];
                  setQuery(selectedSuggestion);
                  setSuggestions([]);
                  setShowSuggestions(false);
                  executeSearch(selectedSuggestion);
                } else if (e.key === 'Escape') {
                  setShowSuggestions(false);
                }
              }}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 2000)}
              onFocus={() => query.length >= 3 && setShowSuggestions(true)}
              placeholder="What are you looking for today?"
              className="w-full pl-14 pr-48 py-5 bg-transparent border-none focus:ring-0 text-lg sm:text-xl outline-none placeholder:text-slate-400 dark:text-white"
              disabled={isLoading}
            />
            <button 
              type="button"
              onClick={handleVoiceSearch}
              className={`absolute right-[140px] p-2 rounded-full transition-colors ${isListening ? 'bg-red-500 text-white animate-pulse' : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
              title="Voice Search"
            >
              <Mic className="w-5 h-5" />
            </button>
            <AnimatePresence>
              {showSuggestions && suggestions.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="absolute top-full left-0 right-0 mt-2 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xl z-[70] overflow-hidden"
                >
                  {suggestions.map((s, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        setQuery(s);
                        setSuggestions([]);
                        setShowSuggestions(false);
                        executeSearch(s);
                      }}
                      className={`w-full text-left px-5 py-3 text-sm transition-colors flex items-center gap-3 ${selectedIndex === i ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700/50'}`}
                    >
                      <Search className="w-4 h-4 opacity-50" />
                      {s}
                      {i === 0 && <span className="ml-auto text-[10px] font-bold bg-slate-100 dark:bg-slate-700 px-1.5 py-0.5 rounded uppercase tracking-widest opacity-50">Tab</span>}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              id="search-form-btn"
              type="submit"
              disabled={isLoading || !query.trim()}
              className="absolute right-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-2xl transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 shadow-sm"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span className="hidden sm:inline">Searching</span>
                </>
              ) : (
                <span>Compare</span>
              )}
            </motion.button>
          </div>
          <div className="flex items-center gap-3 px-5 pb-3 pt-2 border-t border-slate-100 dark:border-slate-700">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">Delivery Preference:</span>
            <select 
              value={deliveryPreference}
              onChange={(e) => setDeliveryPreference(e.target.value)}
              className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-sm font-medium rounded-lg focus:ring-indigo-500 focus:border-indigo-500 block px-3 py-1.5 outline-none cursor-pointer transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
              disabled={isLoading}
            >
              <option value="ASAP">ASAP</option>
              <option value="Scheduled Delivery">Scheduled Delivery</option>
            </select>
          </div>
        </form>
      </motion.div>

      {!result && !isLoading && renderDealsCarousel()}

      {!result && !isLoading && (
        <div id="quick-options" className="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-16 max-w-3xl mx-auto">
          {quickOptions.map((opt) => (
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              key={opt.name}
              onClick={() => handleQuickOption(opt.prompt)}
              className="flex flex-col items-center justify-center p-6 rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-indigo-300 dark:hover:border-indigo-500 hover:shadow-md transition-all group"
            >
              <div className={`p-4 rounded-2xl ${opt.bg} mb-4 group-hover:scale-110 transition-transform`}>
                <opt.icon className={`w-7 h-7 ${opt.color}`} />
              </div>
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{opt.name}</span>
            </motion.button>
          ))}
        </div>
      )}

      <AnimatePresence mode="wait">
        {isLoading && (
          <motion.div
            key="loading"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="max-w-3xl mx-auto w-full"
          >
            <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-6 sm:p-10 shadow-sm animate-pulse">
              <div className="flex items-center justify-between gap-4 mb-8">
                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 bg-slate-200 dark:bg-slate-700 rounded-2xl"></div>
                  <div className="space-y-3">
                    <div className="w-24 h-4 bg-slate-200 dark:bg-slate-700 rounded-md"></div>
                    <div className="w-48 h-8 bg-slate-200 dark:bg-slate-700 rounded-md"></div>
                  </div>
                </div>
                <div className="w-20 h-10 bg-slate-200 dark:bg-slate-700 rounded-xl hidden sm:block"></div>
              </div>
              <div className="space-y-4 mb-8">
                <div className="w-32 h-4 bg-slate-200 dark:bg-slate-700 rounded-md mb-4"></div>
                <div className="w-full h-4 bg-slate-200 dark:bg-slate-700 rounded-md"></div>
                <div className="w-full h-4 bg-slate-200 dark:bg-slate-700 rounded-md"></div>
                <div className="w-3/4 h-4 bg-slate-200 dark:bg-slate-700 rounded-md"></div>
              </div>
              <div className="flex flex-wrap gap-4">
                <div className="flex-1 min-w-[150px] h-24 bg-slate-200 dark:bg-slate-700 rounded-2xl"></div>
                <div className="flex-1 min-w-[150px] h-24 bg-slate-200 dark:bg-slate-700 rounded-2xl"></div>
              </div>
            </div>
          </motion.div>
        )}

        {error && (
          <motion.div
            key="error"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400 p-6 rounded-3xl border border-red-100 dark:border-red-500/20 flex flex-col items-center text-center gap-4 mb-8 max-w-3xl mx-auto shadow-xl"
          >
            <div className="w-12 h-12 bg-red-100 dark:bg-red-500/20 rounded-full flex items-center justify-center">
              <AlertTriangle className="w-6 h-6 text-red-500" />
            </div>
            <div>
              <h3 className="font-bold text-lg mb-1">Something went wrong</h3>
              <p className="text-sm opacity-80">{error}</p>
            </div>
            <div className="flex gap-3 mt-2">
              <button 
                onClick={() => executeSearch(query)}
                className="px-6 py-2 bg-red-500 text-white rounded-xl font-bold text-sm hover:bg-red-600 transition-colors shadow-lg shadow-red-500/20"
              >
                Try again
              </button>
              <button 
                onClick={() => {
                  setError(null);
                  setCurrentPage('home');
                  setQuery('');
                }}
                className="px-6 py-2 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl font-bold text-sm border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                Search again
              </button>
            </div>
          </motion.div>
        )}

        {result && (
          <motion.div
            key="result"
            initial={{ opacity: 0, y: 50, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.95 }}
            transition={{ type: "spring", damping: 20, stiffness: 100 }}
            className="bg-white dark:bg-slate-800 rounded-3xl shadow-xl shadow-slate-200/50 dark:shadow-none border border-slate-200 dark:border-slate-700 overflow-hidden max-w-3xl mx-auto"
          >
            <div className="p-6 sm:p-10">
              <div className="flex items-center justify-between gap-4 mb-8">
                <div className="flex items-center gap-4">
                  <div className="p-4 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-700">
                    {getCategoryIcon(result.category)}
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-1">
                      {result.category}
                    </h2>
                    <div className="flex items-center gap-3">
                      <p className="text-3xl font-extrabold text-slate-900 dark:text-white">
                        {result.top_recommendation}
                      </p>
                      {result.traffic_status && (
                        <div className={`px-2 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                          result.traffic_status.toLowerCase().includes('heavy') ? 'bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400' :
                          result.traffic_status.toLowerCase().includes('moderate') ? 'bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400' :
                          'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        }`}>
                          <Zap className="w-3 h-3" /> {result.traffic_status}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <motion.button
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={() => toggleFavorite(result.top_recommendation)}
                    className="p-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-700 text-slate-400 hover:text-red-500 dark:hover:text-red-400 transition-colors"
                  >
                    <Heart className={`w-6 h-6 ${favorites.includes(result.top_recommendation) ? 'fill-red-500 text-red-500' : ''}`} />
                  </motion.button>
                  
                  <div className="relative">
                    <motion.button
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={() => setShowShareMenu(!showShareMenu)}
                      className="p-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-700 text-slate-400 hover:text-indigo-500 dark:hover:text-indigo-400 transition-colors"
                    >
                      <Share2 className="w-6 h-6" />
                    </motion.button>
                    
                    <AnimatePresence>
                      {showShareMenu && (
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.95 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 10, scale: 0.95 }}
                          className="absolute right-0 mt-2 w-48 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xl z-50 overflow-hidden"
                        >
                          <div className="p-2 space-y-1">
                            <button 
                              onClick={() => handleShare('twitter')}
                              className="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/50 rounded-xl transition-colors"
                            >
                              <Twitter className="w-4 h-4 text-[#1DA1F2]" /> Twitter
                            </button>
                            <button 
                              onClick={() => handleShare('facebook')}
                              className="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/50 rounded-xl transition-colors"
                            >
                              <Facebook className="w-4 h-4 text-[#4267B2]" /> Facebook
                            </button>
                            <button 
                              onClick={() => handleShare('whatsapp')}
                              className="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/50 rounded-xl transition-colors"
                            >
                              <MessageCircle className="w-4 h-4 text-[#25D366]" /> WhatsApp
                            </button>
                            <div className="h-px bg-slate-100 dark:bg-slate-700 my-1 mx-2" />
                            <button 
                              onClick={() => handleShare('copy')}
                              className="w-full flex items-center justify-between px-3 py-2 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/50 rounded-xl transition-colors"
                            >
                              <div className="flex items-center gap-3">
                                <Copy className="w-4 h-4" /> Copy Link
                              </div>
                              {shareCopied && <span className="text-[10px] font-bold text-emerald-500 uppercase">Copied!</span>}
                            </button>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  <div className="hidden sm:flex items-center gap-1.5 bg-amber-50 dark:bg-amber-500/10 px-3 py-1.5 rounded-xl border border-amber-100 dark:border-amber-500/20">
                    <Star className="w-5 h-5 text-amber-500 fill-amber-500" />
                    <span className="font-bold text-amber-700 dark:text-amber-400">{result.average_rating}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-8">
                {/* Price History Chart */}
                {result.price_history && (
                  <TrendGraph 
                    data={result.price_history} 
                    title={result.category.toLowerCase().includes('cab') ? 'Cab Fare Trend' : 'Price History'} 
                  />
                )}

                {/* Surge Prediction and Context Section (Cabs Only) */}
                {result.category.toLowerCase().includes('cab') && (
                  <div id="surge-predictor" className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-700">
                      <div className="flex items-center gap-2 mb-2">
                        <ArrowUpDown className="w-4 h-4 text-indigo-500" />
                        <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Traffic Status</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className={`w-2 h-2 rounded-full ${result.traffic_status === 'heavy' ? 'bg-red-500' : result.traffic_status === 'clearing' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                        <span className="font-bold text-slate-900 dark:text-white capitalize">{result.traffic_status || 'Normal'}</span>
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-700">
                      <div className="flex items-center gap-2 mb-2">
                        <Sun className="w-4 h-4 text-amber-500" />
                        <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Weather</span>
                      </div>
                      <span className="font-bold text-slate-900 dark:text-white">{result.weather_status || 'Clear Skies'}</span>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-700">
                      <div className="flex items-center gap-2 mb-2">
                        <CalendarClock className="w-4 h-4 text-purple-500" />
                        <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Nearby Events</span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {result.nearby_events && result.nearby_events.length > 0 ? (
                          result.nearby_events.map((event, i) => (
                            <span key={i} className="text-[10px] bg-purple-100 dark:bg-purple-500/20 text-purple-600 dark:text-purple-400 px-1.5 py-0.5 rounded font-bold">{event}</span>
                          ))
                        ) : (
                          <span className="text-sm font-bold text-slate-900 dark:text-white">No major events</span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Filter Bar */}
                <div className="flex flex-wrap items-center gap-4 p-4 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-700">
                  <div className="flex items-center gap-2">
                    <Star className="w-4 h-4 text-amber-500" />
                    <select 
                      value={filterRating} 
                      onChange={(e) => setFilterRating(Number(e.target.value))}
                      className="bg-transparent text-sm font-medium focus:outline-none cursor-pointer"
                    >
                      <option value={0}>All Ratings</option>
                      <option value={4}>4+ Stars</option>
                      <option value={4.5}>4.5+ Stars</option>
                    </select>
                  </div>
                  <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-indigo-500" />
                    <select 
                      value={filterMaxDeliveryTime} 
                      onChange={(e) => setFilterMaxDeliveryTime(Number(e.target.value))}
                      className="bg-transparent text-sm font-medium focus:outline-none cursor-pointer"
                    >
                      <option value={120}>Any Time</option>
                      <option value={30}>Under 30 mins</option>
                      <option value={60}>Under 1 hour</option>
                    </select>
                  </div>
                  <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />
                  <div className="flex items-center gap-2">
                    <ArrowUpDown className="w-4 h-4 text-indigo-500" />
                    <select 
                      value={sortBy} 
                      onChange={(e) => setSortBy(e.target.value as any)}
                      className="bg-transparent text-sm font-medium focus:outline-none cursor-pointer"
                    >
                      <option value="default">Default Sort</option>
                      <option value="price">Sort by Price</option>
                      <option value="rating">Sort by Rating</option>
                      <option value="arrival">Sort by Arrival Time</option>
                    </select>
                    {sortBy !== 'default' && (
                      <button 
                        onClick={() => setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')}
                        className="p-1 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md transition-colors"
                        title={sortOrder === 'asc' ? 'Ascending' : 'Descending'}
                      >
                        {sortOrder === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
                      </button>
                    )}
                  </div>
                  <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />
                  <div className="flex items-center gap-2 flex-1 min-w-[150px]">
                    <Search className="w-4 h-4 text-slate-400" />
                    <input 
                      type="text" 
                      placeholder="Filter by brand..." 
                      value={filterProvider}
                      onChange={(e) => setFilterProvider(e.target.value)}
                      className="bg-transparent text-sm font-medium focus:outline-none w-full"
                    />
                  </div>
                </div>

                {/* Comparisons Section */}
                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2">
                    <ArrowUpDown className="w-4 h-4" /> Market Comparison
                  </h3>
                  <div className="grid gap-3">
                    {result.comparisons
                      .filter(c => c.rating >= filterRating)
                      .filter(c => !c.delivery_time_mins || c.delivery_time_mins <= filterMaxDeliveryTime)
                      .filter(c => c.provider.toLowerCase().includes(filterProvider.toLowerCase()))
                      .sort((a, b) => {
                        if (sortBy === 'default') return 0;
                        let valA = 0;
                        let valB = 0;
                        if (sortBy === 'price') {
                          valA = parsePrice(a.price);
                          valB = parsePrice(b.price);
                        } else if (sortBy === 'rating') {
                          valA = a.rating;
                          valB = b.rating;
                        } else if (sortBy === 'arrival') {
                          valA = a.delivery_time_mins || 999;
                          valB = b.delivery_time_mins || 999;
                        }
                        return sortOrder === 'asc' ? valA - valB : valB - valA;
                      })
                      .map((comp, idx) => (
                      <motion.div 
                        key={idx}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.1 }}
                        className={`p-4 rounded-2xl border flex items-center justify-between transition-all ${comp.is_recommended ? 'bg-indigo-50 dark:bg-indigo-500/10 border-indigo-100 dark:border-indigo-500/20 ring-1 ring-indigo-500/20' : 'bg-slate-50 dark:bg-slate-900/50 border-slate-100 dark:border-slate-700'}`}
                      >
                        <div className="flex items-center gap-4">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-lg ${comp.is_recommended ? 'bg-indigo-500 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400'}`}>
                            {comp.provider[0]}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900 dark:text-white">{comp.provider}</span>
                              {comp.is_recommended && (
                                <span className="text-[10px] font-bold bg-indigo-500 text-white px-1.5 py-0.5 rounded uppercase tracking-wider">Best Value</span>
                              )}
                            </div>
                            <div className="flex items-center gap-3 text-xs text-slate-500">
                              <span className="flex items-center gap-1"><Star className="w-3 h-3 text-amber-500 fill-amber-500" /> {comp.rating}</span>
                              {comp.delivery_time_mins && <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {comp.delivery_time_mins} mins</span>}
                            </div>
                          </div>
                        </div>
                        <div className="text-right flex flex-col items-end gap-2">
                          {comp.surge_prediction && (
                            <div className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider mb-1 ${comp.surge_prediction.status === 'WAIT' ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-500/30' : 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30'}`}>
                              {comp.surge_prediction.message}
                            </div>
                          )}
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white">{comp.price}</div>
                            {comp.average_price && (
                              <div className="text-[10px] text-slate-400 font-medium">Avg: {comp.average_price}</div>
                            )}
                          </div>
                          {(result.category.toLowerCase().includes('cab') || 
                            result.category.toLowerCase().includes('food') ||
                            result.category.toLowerCase().includes('grocer') ||
                            result.category.toLowerCase().includes('restaurant') ||
                            result.category.toLowerCase().includes('shopping')) && (
                            <motion.button
                              whileHover={{ scale: 1.05 }}
                              whileTap={{ scale: 0.95 }}
                              onClick={() => handleBookWithRedirect(comp)}
                              className="px-4 py-1.5 bg-indigo-600 text-white text-xs font-bold rounded-lg shadow-md"
                            >
                              {result.category.toLowerCase().includes('cab') ? 'Book' : 'Order'}
                            </motion.button>
                          )}
                        </div>
                      </motion.div>
                    ))}
                    {result.comparisons.length > 0 && result.comparisons
                      .filter(c => c.rating >= filterRating)
                      .filter(c => !c.delivery_time_mins || c.delivery_time_mins <= filterMaxDeliveryTime)
                      .filter(c => c.provider.toLowerCase().includes(filterProvider.toLowerCase())).length === 0 && (
                      <div className="text-center py-8 text-slate-400 italic">
                        No results match your filters.
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-3">Why this option?</h3>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed text-lg">
                    {result.reason_why}
                  </p>
                </div>

                <div className="flex flex-wrap gap-4">
                  <motion.div whileHover={{ y: -2 }} className="bg-slate-50 dark:bg-slate-900 px-5 py-4 rounded-2xl border border-slate-100 dark:border-slate-700 flex-1 min-w-[150px]">
                    <span className="block text-xs font-bold text-slate-400 mb-1 uppercase tracking-widest">
                      Estimated Price
                    </span>
                    <span className="block text-2xl font-extrabold text-slate-900 dark:text-white">
                      {result.price_range}
                    </span>
                  </motion.div>
                  
                  {result.price_history && result.price_history.length > 0 && (
                    <div id="surge-predictor" className="w-full">
                      <TrendGraph 
                        data={result.price_history} 
                        title={result.category.toLowerCase().includes('cab') ? 'Price Trend (Last 2 Hours)' : 'Price Trend (Last Month)'} 
                      />
                    </div>
                  )}

                  {result.delivery_time && (
                    <motion.div whileHover={{ y: -2 }} className="bg-slate-50 dark:bg-slate-900 px-5 py-4 rounded-2xl border border-slate-100 dark:border-slate-700 flex-1 min-w-[150px]">
                      <span className="flex items-center gap-1.5 text-xs font-bold text-slate-400 mb-1 uppercase tracking-widest">
                        <Clock className="w-3.5 h-3.5" /> {result.category.toLowerCase().includes('cab') ? 'Time to Destination' : 'Delivery Time'}
                      </span>
                      <span className="block text-2xl font-extrabold text-slate-900 dark:text-white">
                        {result.delivery_time}
                      </span>
                      {(result.category.toLowerCase().includes('cab') || result.category.toLowerCase().includes('food')) && (
                        <span className="text-[10px] font-bold text-emerald-500 uppercase tracking-wider mt-1 block">
                          {result.category.toLowerCase().includes('cab') ? 'Arriving at destination around' : 'Reaching at'} {calculateETA(result.delivery_time)}
                        </span>
                      )}
                    </motion.div>
                  )}

                  {result.delivery_preference && (
                    <motion.div whileHover={{ y: -2 }} className="bg-slate-50 dark:bg-slate-900 px-5 py-4 rounded-2xl border border-slate-100 dark:border-slate-700 flex-1 min-w-[150px]">
                      <span className="flex items-center gap-1.5 text-xs font-bold text-slate-400 mb-1 uppercase tracking-widest">
                        <CalendarClock className="w-3.5 h-3.5" /> Preference
                      </span>
                      <span className="block text-2xl font-extrabold text-slate-900 dark:text-white">
                        {result.delivery_preference}
                      </span>
                    </motion.div>
                  )}
                </div>

                {/* Map Section */}
                {result.map_data && result.map_data.route.length > 0 && (
                  <div className="pt-4">
                    <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                      <MapPin className="w-4 h-4" /> Trip Route & Points of Interest
                    </h3>
                    <div className="h-[400px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 shadow-sm relative z-0">
                      <MapContainer 
                        bounds={L.latLngBounds(result.map_data.route)}
                        scrollWheelZoom={false} 
                        style={{ height: '100%', width: '100%' }}
                      >
                        <TileLayer
                          attribution='&copy; <a href="https://www.esri.com/">Esri</a>'
                          url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                        />
                        <Polyline positions={result.map_data.route} color="#4f46e5" weight={4} opacity={0.8} />
                        {result.map_data.pois.map((poi, idx) => (
                          <Marker key={idx} position={[poi.lat, poi.lng]}>
                            <Popup>
                              <div className="font-semibold text-slate-800">{poi.name}</div>
                            </Popup>
                          </Marker>
                        ))}
                      </MapContainer>
                    </div>
                  </div>
                )}

                {/* Coupons Section */}
                {result.coupons && result.coupons.length > 0 && (
                  <div className="pt-4">
                    <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                      <Ticket className="w-4 h-4" /> Available Coupons
                    </h3>
                    <div className="grid sm:grid-cols-2 gap-4">
                      {result.coupons.map((coupon, idx) => (
                        <motion.div 
                          whileHover={{ scale: 1.02 }}
                          key={idx} 
                          className="border-2 border-dashed border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-500/10 rounded-2xl p-5 relative overflow-hidden group hover:bg-indigo-50 dark:hover:bg-indigo-500/20 transition-colors"
                        >
                          <div className="flex justify-between items-start mb-3">
                            <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-100 dark:bg-indigo-500/20 px-3 py-1.5 rounded-lg text-sm tracking-wide">
                              {coupon.code}
                            </span>
                            <motion.button 
                              whileHover={{ scale: 1.1 }}
                              whileTap={{ scale: 0.9 }}
                              onClick={() => handleApplyCoupon(coupon.code)}
                              className={`p-1.5 rounded-lg transition-colors flex items-center gap-1 ${copiedCoupon === coupon.code ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400' : 'bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-200 dark:hover:bg-indigo-500/30'}`}
                            >
                              {copiedCoupon === coupon.code ? (
                                <>
                                  <ShieldCheck className="w-4 h-4" />
                                  <span className="text-xs font-bold">Copied!</span>
                                </>
                              ) : (
                                <Scissors className="w-4 h-4" />
                              )}
                            </motion.button>
                          </div>
                          <p className="text-slate-800 dark:text-slate-200 font-medium mb-1.5">{coupon.description}</p>
                          <p className="text-slate-500 dark:text-slate-400 text-xs leading-relaxed">{coupon.terms}</p>
                        </motion.div>
                      ))}
                    </div>
                  </div>
                )}

                {result.order_tracking_url && (
                  <div className="pt-2">
                    <motion.a 
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      href={result.order_tracking_url} 
                      target="_blank" 
                      rel="noopener noreferrer" 
                      className="inline-flex items-center justify-center w-full sm:w-auto gap-2 px-6 py-3 bg-indigo-50 dark:bg-indigo-500/10 hover:bg-indigo-100 dark:hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-400 font-semibold rounded-xl transition-colors"
                    >
                      <ExternalLink className="w-5 h-5" />
                      Track Order (Hypothetical Link)
                    </motion.a>
                  </div>
                )}

                {result.warning && (
                  <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 rounded-2xl p-5 flex items-start gap-4">
                    <div className="p-2 bg-amber-100 dark:bg-amber-500/20 rounded-xl shrink-0">
                      <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-500" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-amber-800 dark:text-amber-400 mb-1 uppercase tracking-widest">Heads up!</h4>
                      <p className="text-amber-700 dark:text-amber-300/80 leading-relaxed">
                        {result.warning}
                      </p>
                    </div>
                  </div>
                )}

                {/* Reviews Section */}
                <div className="pt-8 border-t border-slate-100 dark:border-slate-700">
                  <div className="flex items-center justify-between mb-6">
                    <h3 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <MessageSquare className="w-5 h-5 text-indigo-500" />
                      User Reviews
                    </h3>
                    <div className="sm:hidden flex items-center gap-1.5 bg-amber-50 dark:bg-amber-500/10 px-3 py-1.5 rounded-xl border border-amber-100 dark:border-amber-500/20">
                      <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                      <span className="font-bold text-amber-700 dark:text-amber-400 text-sm">{result.average_rating}</span>
                    </div>
                  </div>

                  <div className="space-y-4 mb-8">
                    {result.reviews?.map((review, idx) => (
                      <motion.div 
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: idx * 0.1 }}
                        key={idx} 
                        className="bg-slate-50 dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-700"
                      >
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 rounded-full flex items-center justify-center">
                              <UserIcon className="w-4 h-4" />
                            </div>
                            <span className="font-bold text-slate-700 dark:text-slate-300">{review.user}</span>
                          </div>
                          <div className="flex items-center gap-0.5">
                            {[...Array(5)].map((_, i) => (
                              <Star 
                                key={i} 
                                className={`w-4 h-4 ${i < review.rating ? 'text-amber-400 fill-amber-400' : 'text-slate-200 dark:text-slate-700'}`} 
                              />
                            ))}
                          </div>
                        </div>
                        <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{review.comment}</p>
                      </motion.div>
                    ))}
                  </div>

                  {/* Add Review Form */}
                  <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-6 rounded-2xl shadow-sm">
                    <h4 className="font-bold text-slate-800 dark:text-white mb-4">Add your review</h4>
                    <form onSubmit={handleReviewSubmit} className="space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-600 dark:text-slate-400 mb-2">Rating</label>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <motion.button
                              whileHover={{ scale: 1.2 }}
                              whileTap={{ scale: 0.9 }}
                              key={star}
                              type="button"
                              onClick={() => setNewReviewRating(star)}
                              className="p-1 focus:outline-none"
                            >
                              <Star 
                                className={`w-8 h-8 ${star <= newReviewRating ? 'text-amber-400 fill-amber-400' : 'text-slate-200 dark:text-slate-700'}`} 
                              />
                            </motion.button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label htmlFor="comment" className="block text-sm font-medium text-slate-600 dark:text-slate-400 mb-2">Comment</label>
                        <textarea
                          id="comment"
                          rows={3}
                          value={newReviewComment}
                          onChange={(e) => setNewReviewComment(e.target.value)}
                          placeholder="Share your experience..."
                          className="w-full p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all resize-none dark:text-white"
                          required
                        />
                      </div>
                      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                        <motion.button
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                          type="submit"
                          disabled={!newReviewComment.trim()}
                          className="w-full sm:w-auto px-6 py-2.5 bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white font-medium rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          Submit Review
                        </motion.button>
                        <AnimatePresence>
                          {reviewSuccess && (
                            <motion.div
                              initial={{ opacity: 0, x: -10 }}
                              animate={{ opacity: 1, x: 0 }}
                              exit={{ opacity: 0, x: -10 }}
                              className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-2"
                            >
                              <ShieldCheck className="w-5 h-5" />
                              Review submitted!
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </form>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </motion.div>
  );

  const renderRedirectModal = () => {
    if (!showRedirectModal) return null;

    return (
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.9, opacity: 0, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.9, opacity: 0, y: 20 }}
            className="bg-white dark:bg-slate-900 rounded-[2.5rem] shadow-2xl w-full max-w-md overflow-hidden border border-white/20 dark:border-slate-800"
          >
            <div className="p-8">
              <div className="flex justify-between items-start mb-6">
                <div className="w-16 h-16 bg-indigo-500/10 rounded-2xl flex items-center justify-center">
                  <Smartphone className="w-8 h-8 text-indigo-500" />
                </div>
                <button 
                  onClick={() => setShowRedirectModal(null)}
                  className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors"
                >
                  <X className="w-6 h-6 text-slate-400" />
                </button>
              </div>

              <h2 className="text-2xl font-black dark:text-white tracking-tight mb-2">
                Open {showRedirectModal.app}?
              </h2>
              <p className="text-slate-500 dark:text-slate-400 mb-8 leading-relaxed">
                We're redirecting you to the {showRedirectModal.app} app. If it doesn't open automatically, you might need to install it.
              </p>

              <div className="space-y-3">
                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    window.open(showRedirectModal.deepLink, '_blank');
                    setShowRedirectModal(null);
                    setBookingStep('booked');
                  }}
                  className="w-full py-4 bg-indigo-600 text-white font-black rounded-2xl text-sm shadow-xl shadow-indigo-600/20 flex items-center justify-center gap-2"
                >
                  <ExternalLink className="w-4 h-4" /> Open App
                </motion.button>

                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    window.open(showRedirectModal.storeLink, '_blank');
                  }}
                  className="w-full py-4 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-black rounded-2xl text-sm flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" /> Install {showRedirectModal.app}
                </motion.button>
              </div>

              {showRedirectModal.alternative && (
                <div className="mt-8 pt-8 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2 mb-4">
                    <Sparkles className="w-4 h-4 text-emerald-500" />
                    <span className="text-[10px] font-black text-emerald-500 uppercase tracking-widest">Next Best Alternative</span>
                  </div>
                  <div className="p-4 bg-emerald-500/5 rounded-2xl border border-emerald-500/10 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-emerald-500 text-white rounded-xl flex items-center justify-center font-bold">
                        {showRedirectModal.alternative.provider[0]}
                      </div>
                      <div>
                        <div className="font-bold dark:text-white">{showRedirectModal.alternative.provider}</div>
                        <div className="text-xs text-slate-500">{showRedirectModal.alternative.price}</div>
                      </div>
                    </div>
                    <button 
                      onClick={() => {
                        setSelectedCab(showRedirectModal.alternative);
                        setBookingStep('confirming');
                        setShowRedirectModal(null);
                      }}
                      className="px-4 py-2 bg-emerald-500 text-white text-xs font-bold rounded-xl shadow-lg shadow-emerald-500/20"
                    >
                      Switch
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      </AnimatePresence>
    );
  };

  const renderGroupLobby = () => {
    if (!groupSession) return null;
    const split = groupSession.bookedRide ? calculateSplit(groupSession.bookedRide.price, groupSession.members.length) : null;

    return (
      <AnimatePresence>
        {showGroupModal && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          >
            <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] w-full max-w-md overflow-hidden shadow-2xl border border-white/20 dark:border-slate-800">
              <div className="p-8">
                <div className="flex justify-between items-center mb-6">
                  <div>
                    <h2 className="text-2xl font-extrabold dark:text-white">Group Ride</h2>
                    <p className="text-sm text-slate-500">Session Code: <span className="font-mono font-bold text-indigo-500">{groupSession.id}</span></p>
                  </div>
                  <button onClick={() => setShowGroupModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors">
                    <ChevronRight className="w-6 h-6 rotate-90 dark:text-white" />
                  </button>
                </div>

                <div className="space-y-4 mb-8">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Members</h3>
                  {groupSession.members.map(member => (
                    <div key={member.uid} className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-100 dark:border-slate-700/50">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-indigo-500/20 rounded-full flex items-center justify-center text-indigo-500 font-bold">
                          {member.name[0]}
                        </div>
                        <span className="font-bold dark:text-white">{member.name}</span>
                      </div>
                      {member.hasPaid ? (
                        <span className="text-[10px] font-bold text-emerald-500 bg-emerald-500/10 px-2 py-1 rounded-full uppercase tracking-widest">Paid</span>
                      ) : (
                        <span className="text-[10px] font-bold text-amber-500 bg-amber-500/10 px-2 py-1 rounded-full uppercase tracking-widest">Pending</span>
                      )}
                    </div>
                  ))}
                </div>

                {groupSession.bookedRide && (
                  <motion.div 
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mb-8 p-6 bg-indigo-600 dark:bg-indigo-600 rounded-[2rem] border border-indigo-400 dark:border-indigo-500 shadow-xl shadow-indigo-500/30 relative overflow-hidden group"
                  >
                    {/* Decorative background elements */}
                    <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full -mr-16 -mt-16 blur-2xl group-hover:scale-110 transition-transform duration-500"></div>
                    <div className="absolute bottom-0 left-0 w-24 h-24 bg-indigo-400/20 rounded-full -ml-12 -mb-12 blur-xl"></div>
                    
                    <div className="relative z-10">
                      <div className="flex justify-between items-start mb-6">
                        <div className="px-3 py-1 bg-white/20 backdrop-blur-md rounded-full text-[10px] font-bold text-white uppercase tracking-widest border border-white/20">
                          Confirmed Booking
                        </div>
                        <div className="text-right">
                          <div className="text-2xl font-black text-white leading-none">{groupSession.bookedRide.price}</div>
                          <div className="text-[10px] font-bold text-indigo-100 uppercase tracking-widest mt-1 opacity-80">Total Fare</div>
                        </div>
                      </div>

                      <div className="flex items-center gap-5 mb-6">
                        <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center font-black text-2xl text-indigo-600 shadow-lg transform -rotate-3 group-hover:rotate-0 transition-transform duration-300">
                          {groupSession.bookedRide.provider[0]}
                        </div>
                        <div className="flex-1">
                          <div className="font-black text-xl text-white tracking-tight mb-1">{groupSession.bookedRide.provider}</div>
                          <div className="flex items-center gap-3">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-50">
                              <Clock className="w-3.5 h-3.5" />
                              {groupSession.bookedRide.delivery_time_mins || 'N/A'} mins arrival
                            </div>
                            <div className="w-1 h-1 bg-indigo-300 rounded-full"></div>
                            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-50">
                              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                              {groupSession.bookedRide.average_rating || '4.5'}
                            </div>
                          </div>
                        </div>
                      </div>

                      <motion.button
                        whileHover={{ scale: 1.02, backgroundColor: 'rgba(255, 255, 255, 1)' }}
                        whileTap={{ scale: 0.98 }}
                        onClick={() => {
                          setSelectedCab(groupSession.bookedRide);
                          setBookingStep('confirming');
                          setShowGroupModal(false);
                          setCurrentPage('cabs');
                        }}
                        className="w-full py-4 bg-white/90 backdrop-blur-md text-indigo-600 font-black rounded-2xl text-sm shadow-lg shadow-black/10 transition-all flex items-center justify-center gap-2"
                      >
                        <ExternalLink className="w-4 h-4" /> View Full Ride Details
                      </motion.button>
                    </div>
                  </motion.div>
                )}

                {groupSession.bookedRide && split && (
                  <div className="bg-indigo-50 dark:bg-indigo-500/10 p-6 rounded-3xl border border-indigo-100 dark:border-indigo-500/20 mb-8">
                    <h3 className="text-xs font-bold text-indigo-500 uppercase tracking-widest mb-4">Split Breakdown</h3>
                    <div className="space-y-2">
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-500">Ride Fare</span>
                        <span className="font-bold dark:text-white">{groupSession.bookedRide.price}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-500">Service Fee (5%)</span>
                        <span className="font-bold dark:text-white">₹{split.fee.toFixed(2)}</span>
                      </div>
                      <div className="h-px bg-indigo-200 dark:bg-indigo-500/30 my-2"></div>
                      <div className="flex justify-between text-lg font-extrabold">
                        <span className="dark:text-white">Total</span>
                        <span className="text-indigo-500">₹{split.total.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-sm mt-4 p-3 bg-white dark:bg-slate-800 rounded-xl border border-indigo-100 dark:border-indigo-500/20">
                        <span className="font-bold text-indigo-500">Your Share</span>
                        <span className="font-extrabold dark:text-white">₹{split.perPerson.toFixed(2)}</span>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex gap-3">
                  {!groupSession.bookedRide ? (
                    <button 
                      onClick={() => {
                        setShowGroupModal(false);
                        setCurrentPage('cabs');
                      }}
                      className="flex-1 py-4 bg-indigo-600 text-white font-bold rounded-2xl hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-600/20"
                    >
                      Search for Ride
                    </button>
                  ) : (
                    <button 
                      onClick={async () => {
                        if (!groupSession) return;
                        const updatedMembers = groupSession.members.map(m => 
                          m.uid === auth.currentUser?.uid ? { ...m, hasPaid: true } : m
                        );
                        try {
                          await updateDoc(doc(db, 'groupSessions', groupSession.id), {
                            members: updatedMembers
                          });
                          confetti();
                        } catch (err) {
                          console.error("Payment sync failed:", err);
                        }
                      }}
                      className="flex-1 py-4 bg-emerald-600 text-white font-bold rounded-2xl hover:bg-emerald-700 transition-all shadow-xl shadow-emerald-600/20"
                    >
                      Pay My Share
                    </button>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    );
  };
  const renderCabs = () => (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.05 }}
      className="max-w-3xl mx-auto px-4 py-8 pb-24 relative z-10"
    >
      <div className="bg-white/60 dark:bg-slate-800/60 backdrop-blur-2xl rounded-[2.5rem] border border-white/20 dark:border-slate-700/30 shadow-2xl p-8 sm:p-10">
        <div className="flex justify-between items-start mb-2">
          <div>
            <h2 className="text-3xl font-extrabold dark:text-white tracking-tight">Compare Cab Fares</h2>
            <p className="text-slate-500 dark:text-slate-400">Find the cheapest ride for your journey</p>
          </div>
          <button 
            id="group-ride"
            onClick={() => groupSession ? setShowGroupModal(true) : createGroupSession()}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-500/10 text-indigo-500 rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-indigo-500/20 transition-all"
          >
            <UserIcon className="w-4 h-4" />
            {groupSession ? 'Group Lobby' : 'Start Group'}
          </button>
        </div>

        {!groupSession && (
          <div className="mb-8 flex gap-2">
            <input 
              type="text" 
              placeholder="Enter 6-digit code to join"
              maxLength={6}
              className="flex-1 px-4 py-2 bg-slate-100 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl text-sm dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  joinGroupSession((e.target as HTMLInputElement).value);
                }
              }}
            />
            <button 
              onClick={(e) => {
                const input = (e.currentTarget.previousSibling as HTMLInputElement);
                joinGroupSession(input.value);
              }}
              className="px-4 py-2 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-slate-300 dark:hover:bg-slate-700 transition-all"
            >
              Join
            </button>
          </div>
        )}

        <div className="bg-amber-900/20 border border-amber-900/50 rounded-2xl p-5 mb-8 flex items-start gap-4">
          <AlertTriangle className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
          <div>
            <h4 className="text-amber-500 font-bold text-sm">Get Prices from Uber and Ola</h4>
            <p className="text-amber-600/80 text-xs mt-1 leading-relaxed">Connect your accounts in Settings for account specific pricing and faster booking.</p>
          </div>
        </div>

        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold dark:text-white uppercase text-xs tracking-widest text-slate-400">Routes</h3>
          <button className="p-2 bg-slate-200/50 dark:bg-slate-800/50 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"><ArrowUpDown className="w-4 h-4 text-slate-500" /></button>
        </div>

        <div className="bg-white/50 dark:bg-slate-900/50 rounded-3xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-inner">
          <div 
            className="p-5 border-b border-slate-200 dark:border-slate-700 flex flex-col cursor-pointer hover:bg-white/80 dark:hover:bg-slate-800/80 transition-all"
            onClick={() => setShowLocationModal('from')}
          >
            <span className="text-[10px] font-bold text-emerald-500 mb-2 tracking-widest uppercase">FROM</span>
            <div className="flex items-center gap-4">
              <div className="w-3 h-3 rounded-full bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.5)]"></div>
              <span className="font-bold dark:text-white flex-1 truncate flex items-center gap-3 text-lg">
                {isLocating ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin text-emerald-500" />
                    Locating...
                  </>
                ) : (
                  cabFrom || 'Set Pickup Location'
                )}
              </span>
              <ChevronRight className="w-5 h-5 text-slate-400" />
            </div>
          </div>
          <div 
            className="p-5 flex flex-col cursor-pointer hover:bg-white/80 dark:hover:bg-slate-800/80 transition-all"
            onClick={() => setShowLocationModal('to')}
          >
            <span className="text-[10px] font-bold text-red-500 mb-2 tracking-widest uppercase">TO</span>
            <div className="flex items-center gap-4">
              <div className="w-3 h-3 rounded-full bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.5)]"></div>
              <span className="font-bold dark:text-white flex-1 truncate text-lg">{cabTo || 'Set Drop-off Location'}</span>
              <ChevronRight className="w-5 h-5 text-slate-400" />
            </div>
          </div>
        </div>
        
        <div className="mt-6">
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-bold dark:text-white uppercase text-xs tracking-widest text-slate-400">Schedule</h3>
            {scheduledTime && (
              <button 
                onClick={() => setScheduledTime(null)}
                className="text-[10px] font-bold text-red-500 uppercase tracking-widest hover:underline"
              >
                Clear
              </button>
            )}
          </div>
          <div className="bg-white/50 dark:bg-slate-900/50 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 flex items-center gap-4 hover:bg-white/80 dark:hover:bg-slate-800/80 transition-all cursor-pointer relative overflow-hidden">
            <CalendarClock className="w-5 h-5 text-indigo-500 shrink-0" />
            <div className="flex-1">
              <span className="text-[10px] font-bold text-slate-400 tracking-widest uppercase block mb-1">PICKUP TIME</span>
              <input 
                type="datetime-local" 
                className="w-full bg-transparent border-none outline-none font-bold dark:text-white text-sm appearance-none"
                value={scheduledTime || ''}
                onChange={(e) => setScheduledTime(e.target.value)}
              />
            </div>
          </div>
        </div>
        
        <motion.button 
          whileHover={{ scale: 1.02, y: -2 }}
          whileTap={{ scale: 0.98 }}
          disabled={!cabFrom || !cabTo}
          onClick={handleCabSearch}
          className="w-full mt-8 py-5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 text-white font-extrabold text-lg rounded-2xl transition-all shadow-xl shadow-indigo-600/20"
        >
          Search Cabs
        </motion.button>
      </div>
    </motion.div>
  );

  const renderLocationModal = () => (
    <AnimatePresence>
      {showLocationModal && (
        <motion.div 
          initial={{ opacity: 0, y: "100%" }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: "100%" }}
          transition={{ type: "spring", damping: 25, stiffness: 200 }}
          className="fixed inset-0 z-50 bg-white dark:bg-[#0f172a] flex flex-col"
        >
          <div className="flex items-center gap-4 p-4 border-b border-slate-200 dark:border-slate-800">
            <motion.button 
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={() => setShowLocationModal(null)}
              className="p-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ChevronLeft className="w-6 h-6 dark:text-white" />
            </motion.button>
            <div>
              <h2 className="font-bold dark:text-white">
                {showLocationModal === 'from' ? 'Set Pickup Location' : 'Set Drop-off Location'}
              </h2>
              <p className="text-xs text-slate-500">Enter your {showLocationModal === 'from' ? 'pickup' : 'destination'} address</p>
            </div>
          </div>
          <div className="p-4 relative">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
              <input 
                autoFocus
                type="text"
                placeholder="Search for an address..."
                className="w-full pl-12 pr-4 py-3 bg-slate-100 dark:bg-slate-800 border-none rounded-xl dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                value={showLocationModal === 'from' ? cabFrom : cabTo}
                onChange={(e) => {
                  const val = e.target.value;
                  if (showLocationModal === 'from') setCabFrom(val);
                  else setCabTo(val);
                  setSelectedIndex(-1);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Tab' && suggestions.length > 0) {
                    e.preventDefault();
                    const index = selectedIndex === -1 ? 0 : selectedIndex;
                    if (showLocationModal === 'from') setCabFrom(suggestions[index]);
                    else setCabTo(suggestions[index]);
                    setSuggestions([]);
                    setShowSuggestions(false);
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSelectedIndex(prev => (prev + 1) % suggestions.length);
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSelectedIndex(prev => (prev - 1 + suggestions.length) % suggestions.length);
                  } else if (e.key === 'Enter') {
                    if (selectedIndex !== -1) {
                      if (showLocationModal === 'from') setCabFrom(suggestions[selectedIndex]);
                      else setCabTo(suggestions[selectedIndex]);
                      setSuggestions([]);
                      setShowSuggestions(false);
                    } else {
                      setShowLocationModal(null);
                    }
                  } else if (e.key === 'Escape') {
                    setShowLocationModal(null);
                  }
                }}
                onFocus={() => {
                  const val = showLocationModal === 'from' ? cabFrom : cabTo;
                  if (val.length >= 3) setShowSuggestions(true);
                }}
              />
              <AnimatePresence>
                {showSuggestions && suggestions.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="absolute top-full left-0 right-0 mt-2 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xl z-[70] overflow-hidden"
                  >
                    {suggestions.map((s, i) => (
                      <button
                        key={i}
                        onClick={() => {
                          if (showLocationModal === 'from') setCabFrom(s);
                          else setCabTo(s);
                          setSuggestions([]);
                          setShowSuggestions(false);
                        }}
                        className={`w-full text-left px-5 py-3 text-sm transition-colors flex items-center gap-3 ${selectedIndex === i ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700/50'}`}
                      >
                        <MapPin className="w-4 h-4 opacity-50" />
                        {s}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
            <div className="w-16 h-16 bg-blue-500/10 rounded-full flex items-center justify-center mb-4">
              <MapPin className="w-8 h-8 text-blue-500" />
            </div>
            <h3 className="font-bold dark:text-white mb-2">Find Your Location</h3>
            <p className="text-sm text-slate-500">Enter at least 3 characters to see address suggestions (Press Tab to select)</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  const handleBookWithRedirect = async (cab: Comparison) => {
    // In a real app, we'd check if the app is installed. 
    // Since we're in a web environment, we'll simulate the "Smart Redirect" workflow.
    
    const deepLinks: Record<string, string> = {
      'Uber': 'uber://?action=setPickup&pickup=my_location',
      'Ola': 'olacabs://',
      'Bolt': 'bolt://',
      'Zomato': 'zomato://',
      'Swiggy': 'swiggy://',
      'Amazon': 'amazon://',
      'Flipkart': 'flipkart://'
    };

    const storeLinks: Record<string, string> = {
      'Uber': 'https://apps.apple.com/app/uber/id368677368',
      'Ola': 'https://apps.apple.com/app/olacabs/id539179365',
      'Bolt': 'https://apps.apple.com/app/bolt/id675033630',
      'Zomato': 'https://apps.apple.com/app/zomato/id334235348',
      'Swiggy': 'https://apps.apple.com/app/swiggy-food-order-delivery/id989540920',
      'Amazon': 'https://apps.apple.com/app/amazon/id284873304',
      'Flipkart': 'https://apps.apple.com/app/flipkart-online-shopping-app/id745015084'
    };

    const deepLink = deepLinks[cab.provider] || '#';
    const storeLink = storeLinks[cab.provider] || '#';

    // Simulate "App Not Installed" for demo purposes if it's not Uber
    if (cab.provider !== 'Uber') {
      // Find next best price as alternative
      const alternative = result?.comparisons?.find(c => c.provider !== cab.provider) || null;
      
      setShowRedirectModal({
        app: cab.provider,
        deepLink,
        storeLink,
        alternative
      });
    } else {
      // If "installed", open deep link
      window.open(deepLink, '_blank');
      setBookingStep('booked');
    }
  };

  const renderDashboard = () => {
    const totalCoupons = history.reduce((acc, curr) => acc + (curr.coupons?.length || 0), 0);
    const avgRating = history.length 
      ? (history.reduce((acc, curr) => acc + curr.average_rating, 0) / history.length).toFixed(1) 
      : '0.0';

    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 1.05 }}
        className="max-w-5xl mx-auto px-4 py-12 pb-24 relative z-10"
      >
        <div className="bg-white/60 dark:bg-slate-800/60 backdrop-blur-2xl rounded-[2.5rem] border border-white/20 dark:border-slate-700/30 shadow-2xl p-8 sm:p-12">
          <div className="mb-10">
            <h2 className="text-3xl font-extrabold text-slate-900 dark:text-white mb-2">Your Dashboard</h2>
            <p className="text-slate-600 dark:text-slate-400">Track your searches, savings, and recommendations.</p>
          </div>

          <div className="grid sm:grid-cols-3 gap-6 mb-12">
          <motion.div whileHover={{ y: -5 }} className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm">
            <div className="text-slate-500 dark:text-slate-400 text-sm font-bold uppercase tracking-widest mb-2">Total Searches</div>
            <div className="text-5xl font-extrabold text-slate-900 dark:text-white">{history.length}</div>
          </motion.div>
          <motion.div whileHover={{ y: -5 }} className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm">
            <div className="text-slate-500 dark:text-slate-400 text-sm font-bold uppercase tracking-widest mb-2">Coupons Found</div>
            <div className="text-5xl font-extrabold text-indigo-600 dark:text-indigo-400">{totalCoupons}</div>
          </motion.div>
          <motion.div whileHover={{ y: -5 }} className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm">
            <div className="text-slate-500 dark:text-slate-400 text-sm font-bold uppercase tracking-widest mb-2">Avg Rating Seen</div>
            <div className="text-5xl font-extrabold text-amber-500 flex items-center gap-2">
              {avgRating} <Star className="w-8 h-8 fill-amber-500 text-amber-500" />
            </div>
          </motion.div>
        </div>

        <div className="flex gap-4 mb-6 border-b border-slate-200 dark:border-slate-800 pb-4">
          <motion.button 
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => setDashboardTab('history')}
            className={`text-lg font-bold transition-colors ${dashboardTab === 'history' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}`}
          >
            Recent Activity
          </motion.button>
          <motion.button 
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => setDashboardTab('favorites')}
            className={`text-lg font-bold transition-colors flex items-center gap-2 ${dashboardTab === 'favorites' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}`}
          >
            Favorites <Heart className={`w-4 h-4 ${dashboardTab === 'favorites' ? 'fill-indigo-600 dark:fill-indigo-400' : ''}`} />
          </motion.button>
        </div>

        {dashboardTab === 'history' && history.length === 0 ? (
          <div className="bg-slate-50 dark:bg-slate-900 p-12 rounded-3xl border border-slate-200 dark:border-slate-800 text-center">
            <Search className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-4" />
            <h4 className="text-lg font-bold text-slate-700 dark:text-slate-300 mb-2">No searches yet</h4>
            <p className="text-slate-500 dark:text-slate-500 mb-6">Start comparing to see your history and saved coupons here.</p>
            <motion.button 
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => setCurrentPage('search')}
              className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-xl transition-colors"
            >
              Go to Search
            </motion.button>
          </div>
        ) : dashboardTab === 'favorites' && history.filter(item => favorites.includes(item.top_recommendation)).length === 0 ? (
          <div className="bg-slate-50 dark:bg-slate-900 p-12 rounded-3xl border border-slate-200 dark:border-slate-800 text-center">
            <Heart className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-4" />
            <h4 className="text-lg font-bold text-slate-700 dark:text-slate-300 mb-2">No favorites yet</h4>
            <p className="text-slate-500 dark:text-slate-500 mb-6">Click the heart icon on any recommendation to save it here.</p>
            <motion.button 
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => setCurrentPage('search')}
              className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-xl transition-colors"
            >
              Discover
            </motion.button>
          </div>
        ) : (
          <div className="space-y-4">
            <AnimatePresence mode="popLayout">
              {(dashboardTab === 'history' ? history : history.filter(item => favorites.includes(item.top_recommendation))).map((item, idx) => (
                <motion.div 
                  layout
                  initial={{ opacity: 0, scale: 0.9, y: 20 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9, y: -20 }}
                  transition={{ duration: 0.2, delay: idx * 0.05 }}
                  key={item.top_recommendation + idx} 
                  className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:shadow-md transition-shadow"
                >
                  <div className="flex items-center gap-4">
                    <div className="p-4 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-700 shrink-0">
                      {getCategoryIcon(item.category)}
                    </div>
                    <div>
                      <div className="font-bold text-lg text-slate-900 dark:text-white mb-1">{item.top_recommendation}</div>
                      <div className="text-sm font-medium text-slate-500 dark:text-slate-400 flex items-center gap-2">
                        <span className="uppercase tracking-wider text-xs">{item.category}</span> 
                        <span>•</span> 
                        <span className="text-slate-700 dark:text-slate-300">{item.price_range}</span>
                      </div>
                    </div>
                  </div>
                    <div className="flex items-center gap-4 sm:justify-end">
                      {item.user_rating && (
                        <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 rounded-lg text-sm font-bold">
                          <Star className="w-4 h-4 fill-emerald-500 text-emerald-500" /> Your Rating: {item.user_rating}
                        </div>
                      )}
                      {item.coupons && item.coupons.length > 0 && (
                        <div className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 rounded-lg text-sm font-bold">
                          <Ticket className="w-4 h-4" /> {item.coupons.length} Coupon{item.coupons.length > 1 ? 's' : ''}
                        </div>
                      )}
                      <div className="flex items-center gap-1 px-3 py-1.5 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 rounded-lg text-sm font-bold">
                        <Star className="w-4 h-4 fill-amber-500 text-amber-500" /> {item.average_rating}
                      </div>
                    <motion.button
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={() => toggleFavorite(item.top_recommendation)}
                      className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-700 text-slate-400 hover:text-red-500 dark:hover:text-red-400 transition-colors"
                    >
                      <Heart className={`w-5 h-5 ${favorites.includes(item.top_recommendation) ? 'fill-red-500 text-red-500' : ''}`} />
                    </motion.button>
                    <motion.button
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => handleBookAgain(item)}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold rounded-xl shadow-sm transition-colors flex items-center gap-2"
                    >
                      <Zap className="w-4 h-4" /> Book Again
                    </motion.button>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}
        </div>
      </motion.div>
    );
  };

  const renderSettings = () => (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.05 }}
      className="max-w-2xl mx-auto px-4 py-8 pb-24 relative z-10"
    >
      <div className="bg-white/60 dark:bg-slate-800/60 backdrop-blur-2xl rounded-[2.5rem] border border-white/20 dark:border-slate-700/30 shadow-2xl p-8 sm:p-10">
        <h2 className="text-3xl font-extrabold mb-8 dark:text-white tracking-tight">Profile & Settings</h2>
        
        <div className="space-y-6">
        <motion.div whileHover={{ y: -2 }} className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm">
          <h3 className="text-lg font-bold mb-4 dark:text-white flex items-center gap-2">
            <UserIcon className="w-5 h-5 text-indigo-500" /> Personal Preferences
          </h3>
          
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-600 dark:text-slate-400 mb-2">Preferred Language</label>
              <select 
                value={prefs.language}
                onChange={(e) => setPrefs({...prefs, language: e.target.value})}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 outline-none dark:text-white focus:ring-2 focus:ring-indigo-500"
              >
                <option>English</option>
                <option>Spanish</option>
                <option>French</option>
                <option>Hindi</option>
                <option>Mandarin</option>
              </select>
            </div>
            
            <div className="relative">
              <label className="block text-sm font-medium text-slate-600 dark:text-slate-400 mb-2">Default Delivery Location</label>
              <input 
                type="text"
                value={prefs.location}
                onChange={(e) => {
                  setPrefs({...prefs, location: e.target.value});
                  setSelectedIndex(-1);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Tab' && suggestions.length > 0) {
                    e.preventDefault();
                    const index = selectedIndex === -1 ? 0 : selectedIndex;
                    setPrefs({...prefs, location: suggestions[index]});
                    setSuggestions([]);
                    setShowSuggestions(false);
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSelectedIndex(prev => (prev + 1) % suggestions.length);
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSelectedIndex(prev => (prev - 1 + suggestions.length) % suggestions.length);
                  } else if (e.key === 'Enter' && selectedIndex !== -1) {
                    e.preventDefault();
                    setPrefs({...prefs, location: suggestions[selectedIndex]});
                    setSuggestions([]);
                    setShowSuggestions(false);
                  } else if (e.key === 'Escape') {
                    setShowSuggestions(false);
                  }
                }}
                onFocus={() => prefs.location.length >= 3 && setShowSuggestions(true)}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                placeholder="e.g. 123 Main St, New York, NY"
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 outline-none dark:text-white focus:ring-2 focus:ring-indigo-500"
              />
              <AnimatePresence>
                {showSuggestions && suggestions.length > 0 && currentPage === 'settings' && (
                  <motion.div
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="absolute top-full left-0 right-0 mt-2 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xl z-[70] overflow-hidden"
                  >
                    {suggestions.map((s, i) => (
                      <button
                        key={i}
                        onClick={() => {
                          setPrefs({...prefs, location: s});
                          setSuggestions([]);
                          setShowSuggestions(false);
                        }}
                        className={`w-full text-left px-5 py-3 text-sm transition-colors flex items-center gap-3 ${selectedIndex === i ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700/50'}`}
                      >
                        <MapPin className="w-4 h-4 opacity-50" />
                        {s}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-600 dark:text-slate-400 mb-2">Default Payment Method</label>
              <select 
                value={prefs.payment}
                onChange={(e) => setPrefs({...prefs, payment: e.target.value})}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 outline-none dark:text-white focus:ring-2 focus:ring-indigo-500"
              >
                <option>Credit Card (ending in 4242)</option>
                <option>PayPal</option>
                <option>Apple Pay</option>
                <option>Google Pay</option>
              </select>
            </div>
          </div>
        </motion.div>

        <motion.div whileHover={{ y: -2 }} className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm">
          <h3 className="text-lg font-bold mb-4 dark:text-white flex items-center gap-2">
            <Moon className="w-5 h-5 text-indigo-500" /> Appearance
          </h3>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <span className="font-medium dark:text-white">Theme Preference</span>
            <motion.button 
              whileTap={{ scale: 0.95 }}
              onClick={() => setIsDarkMode(!isDarkMode)} 
              className={`relative flex items-center gap-1.5 p-1 rounded-2xl transition-all duration-500 border ${
                isDarkMode 
                  ? 'bg-slate-900 border-slate-700 shadow-inner' 
                  : 'bg-slate-50 border-slate-200 shadow-sm'
              }`}
            >
              <div className={`flex items-center gap-2 px-6 py-2.5 rounded-xl transition-all duration-300 ${
                !isDarkMode 
                  ? 'bg-white text-amber-600 shadow-sm' 
                  : 'text-slate-400 hover:text-slate-600'
              }`}>
                <Sun className="w-5 h-5" />
                <span className="text-sm font-bold">Light Mode</span>
              </div>
              <div className={`flex items-center gap-2 px-6 py-2.5 rounded-xl transition-all duration-300 ${
                isDarkMode 
                  ? 'bg-indigo-600 text-white shadow-md' 
                  : 'text-slate-500 hover:text-slate-300'
              }`}>
                <Moon className="w-5 h-5" />
                <span className="text-sm font-bold">Dark Mode</span>
              </div>
            </motion.button>
          </div>
        </motion.div>
      </div>
      </div>
    </motion.div>
  );

  const renderBookingConfirmation = () => (
    <AnimatePresence>
      {bookingStep !== 'idle' && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ scale: 0.9, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.9, y: 20 }}
            className="bg-white dark:bg-slate-800 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md overflow-hidden"
          >
            {bookingStep === 'confirming' ? (
              <div className="p-6 sm:p-8">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-xl font-bold dark:text-white">Confirm Booking</h3>
                  <button 
                    onClick={() => setBookingStep('idle')}
                    className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors"
                  >
                    <ChevronLeft className="w-5 h-5 dark:text-white" />
                  </button>
                </div>

                <div className="space-y-6">
                  <div className="bg-slate-50 dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-700">
                    <div className="flex items-center gap-4 mb-4">
                      <div className="w-12 h-12 bg-indigo-600 rounded-xl flex items-center justify-center text-white font-bold text-xl">
                        {selectedCab?.provider[0]}
                      </div>
                      <div>
                        <h4 className="font-bold dark:text-white">{selectedCab?.provider}</h4>
                        <div className="flex items-center gap-1 text-xs text-amber-500">
                          <Star className="w-3 h-3 fill-amber-500" /> {selectedCab?.rating}
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-between items-center pt-4 border-t border-slate-200 dark:border-slate-700">
                      <span className="text-sm text-slate-500">Estimated Fare</span>
                      <span className="text-xl font-extrabold text-indigo-600 dark:text-indigo-400">{selectedCab?.price}</span>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="flex gap-3">
                      <div className="flex flex-col items-center gap-1">
                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-500"></div>
                        <div className="w-0.5 h-8 bg-slate-200 dark:bg-slate-700"></div>
                      </div>
                      <div className="flex-1">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Pickup</span>
                        <p className="text-sm font-medium dark:text-white truncate">{cabFrom}</p>
                      </div>
                    </div>
                    <div className="flex gap-3">
                      <div className="w-2.5 h-2.5 rounded-full bg-red-500"></div>
                      <div className="flex-1">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Drop-off</span>
                        <p className="text-sm font-medium dark:text-white truncate">{cabTo}</p>
                      </div>
                    </div>
                  </div>

                  {result?.map_data && result.map_data.route && result.map_data.route.length > 0 && (
                    <div className="h-40 w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 relative group">
                      <MapContainer 
                        center={result.map_data.route[0]} 
                        zoom={11} 
                        style={{ height: '100%', width: '100%' }}
                        zoomControl={false}
                        dragging={false}
                        scrollWheelZoom={false}
                        doubleClickZoom={false}
                      >
                        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                        <Polyline positions={result.map_data.route} color="#4f46e5" weight={4} opacity={0.8} />
                        <Marker position={result.map_data.route[0]} />
                        <Marker position={result.map_data.route[result.map_data.route.length - 1]} />
                      </MapContainer>
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-900/20 to-transparent pointer-events-none"></div>
                      <div className="absolute bottom-2 right-2 bg-white/80 dark:bg-slate-800/80 backdrop-blur-sm px-2 py-1 rounded text-[8px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest">
                        Route Preview
                      </div>
                    </div>
                  )}

                  <div className="pt-4">
                    <motion.button
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      onClick={() => {
                        setBookingStep('booked');
                        confetti({
                          particleCount: 150,
                          spread: 70,
                          origin: { y: 0.6 }
                        });
                      }}
                      className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-2xl shadow-lg shadow-indigo-600/20 transition-all"
                    >
                      Confirm & Book Ride
                    </motion.button>
                    <p className="text-center text-[10px] text-slate-400 mt-4 px-4">
                      By confirming, you agree to the terms of service and estimated fare.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-6 sm:p-8 text-center">
                <div className="w-16 h-16 bg-emerald-100 dark:bg-emerald-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                  <ShieldCheck className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
                </div>
                <h3 className="text-xl font-bold dark:text-white mb-1">Ride Booked!</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
                  Your {selectedCab?.provider} is on the way.
                </p>

                {result?.map_data && result.map_data.route && result.map_data.route.length > 0 && (
                  <div className="h-48 w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 relative mb-6">
                    <MapContainer 
                      center={result.map_data.route[0]} 
                      zoom={14} 
                      style={{ height: '100%', width: '100%' }}
                      zoomControl={false}
                    >
                      <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                      <Marker position={result.map_data.route[0]} />
                      {cabLivePosition && (
                        <Marker 
                          position={cabLivePosition}
                          icon={L.divIcon({
                            className: 'custom-cab-icon',
                            html: `<div class="w-8 h-8 bg-indigo-600 rounded-full flex items-center justify-center text-white shadow-lg border-2 border-white animate-pulse">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>
                                   </div>`,
                            iconSize: [32, 32],
                            iconAnchor: [16, 16]
                          })}
                        />
                      )}
                    </MapContainer>
                    <div className="absolute top-2 left-2 bg-white/90 dark:bg-slate-800/90 backdrop-blur-sm px-3 py-1.5 rounded-full text-[10px] font-bold text-indigo-600 dark:text-indigo-400 shadow-sm flex items-center gap-2">
                      <div className="w-2 h-2 bg-indigo-600 rounded-full animate-ping"></div>
                      LIVE TRACKING
                    </div>
                  </div>
                )}

                <div className="bg-slate-50 dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-700 mb-6 text-left">
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-xs text-slate-500 uppercase font-bold tracking-wider">ETA</span>
                    <span className="text-sm font-bold text-emerald-500">{selectedCab?.delivery_time_mins || 5} mins</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-slate-500 uppercase font-bold tracking-wider">Reaching at</span>
                    <span className="text-sm font-bold dark:text-white">{calculateETA(`${selectedCab?.delivery_time_mins || 5} mins`)}</span>
                  </div>
                </div>

                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    setBookingStep('idle');
                    setCurrentPage('history');
                  }}
                  className="w-full py-4 bg-slate-900 dark:bg-slate-700 text-white font-bold rounded-2xl transition-all"
                >
                  View in History
                </motion.button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  const renderLoginModal = () => (
    <AnimatePresence>
      {showLoginModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            className="bg-white dark:bg-slate-800 rounded-[2.5rem] shadow-2xl border border-white/20 dark:border-slate-700/50 w-full max-w-md overflow-hidden"
          >
            <div className="p-8">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-2xl font-bold dark:text-white">Sign in to Complify AI</h3>
                <button onClick={() => setShowLoginModal(false)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors">
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>

              {!confirmationResult ? (
                <div className="space-y-4">
                  <motion.button
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={async () => {
                      try {
                        await signInWithPopup(auth, googleProvider);
                        setShowLoginModal(false);
                      } catch (err) {
                        console.error("Google sign in failed:", err);
                      }
                    }}
                    className="w-full py-4 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-2xl flex items-center justify-center gap-3 font-bold text-slate-700 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-600 transition-all shadow-sm"
                  >
                    <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" className="w-5 h-5" alt="Google" />
                    Continue with Google
                  </motion.button>

                  <div className="relative my-6">
                    <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-slate-200 dark:border-slate-700"></div></div>
                    <div className="relative flex justify-center text-xs uppercase"><span className="bg-white dark:bg-slate-800 px-2 text-slate-400 font-bold tracking-widest">Or</span></div>
                  </div>

                  <div className="space-y-3">
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-wider px-1">Phone Number</label>
                    <div className="flex gap-2">
                      <input
                        type="tel"
                        placeholder="+1234567890"
                        value={phoneNumber}
                        onChange={(e) => setPhoneNumber(e.target.value)}
                        className="flex-1 px-5 py-4 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-indigo-500 outline-none dark:text-white transition-all"
                      />
                      <motion.button
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={handleSendCode}
                        disabled={isSendingCode || !phoneNumber}
                        className="px-6 py-4 bg-indigo-600 text-white font-bold rounded-2xl disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-indigo-500/20"
                      >
                        {isSendingCode ? <Loader2 className="w-5 h-5 animate-spin" /> : <ArrowRight className="w-5 h-5" />}
                      </motion.button>
                    </div>
                    <p className="text-[10px] text-slate-400 px-1">Include country code (e.g., +1 for USA, +91 for India)</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-3">
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-wider px-1">Verification Code</label>
                    <input
                      type="text"
                      placeholder="Enter 6-digit code"
                      value={verificationCode}
                      onChange={(e) => setVerificationCode(e.target.value)}
                      className="w-full px-5 py-4 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-indigo-500 outline-none dark:text-white transition-all text-center text-2xl tracking-[0.5em] font-bold"
                      maxLength={6}
                    />
                  </div>
                  <motion.button
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={handleVerifyCode}
                    disabled={isVerifyingCode || verificationCode.length !== 6}
                    className="w-full py-4 bg-indigo-600 text-white font-bold rounded-2xl disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-indigo-500/20"
                  >
                    {isVerifyingCode ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : 'Verify & Sign In'}
                  </motion.button>
                  <button 
                    onClick={() => setConfirmationResult(null)}
                    className="w-full text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Back to phone entry
                  </button>
                </div>
              )}
              <div id="recaptcha-container"></div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  const NavItem = ({ icon: Icon, label, id }: { icon: any, label: string, id: any }) => (
    <motion.button 
      whileHover={{ scale: 1.1 }}
      whileTap={{ scale: 0.9 }}
      onClick={() => setCurrentPage(id)}
      className={`flex flex-col items-center gap-1 p-2 transition-colors ${currentPage === id ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'}`}
    >
      <Icon className="w-6 h-6" />
      <span className="text-[10px] font-bold">{label}</span>
    </motion.button>
  );

  return (
    <ErrorBoundary>
      <div>
        {renderGroupLobby()}
        {renderRedirectModal()}
        {renderLoginModal()}
        <div className="min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans transition-colors duration-200 pb-20 relative overflow-hidden">
          {/* Background blobs and patterns */}
          <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-full bg-[radial-gradient(#e2e8f0_1px,transparent_1px)] dark:bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:32px_32px] opacity-40"></div>
            
            {/* Noise Texture Overlay */}
            <div className="absolute inset-0 opacity-[0.03] dark:opacity-[0.05] mix-blend-overlay pointer-events-none" style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")` }}></div>

            <motion.div 
              key={`${currentPage}-blob-1`}
              animate={{ 
                x: [0, 100, -50, 0],
                y: [0, -50, 100, 0],
                scale: [1, 1.4, 0.8, 1],
                rotate: [0, 120, 240, 360]
              }}
              transition={{ duration: 25, repeat: Infinity, ease: "easeInOut" }}
              className={`absolute -top-[10%] -left-[10%] w-[60%] h-[60%] rounded-full ${blobColors[0]} blur-[140px] transition-colors duration-2000`} 
            />
            <motion.div 
              key={`${currentPage}-blob-2`}
              animate={{ 
                x: [0, -120, 80, 0],
                y: [0, 100, -80, 0],
                scale: [1, 1.3, 1.1, 1],
                rotate: [0, -120, -240, -360]
              }}
              transition={{ duration: 30, repeat: Infinity, ease: "easeInOut" }}
              className={`absolute top-[20%] -right-[15%] w-[55%] h-[55%] rounded-full ${blobColors[1]} blur-[140px] transition-colors duration-2000`} 
            />
            <motion.div 
              key={`${currentPage}-blob-3`}
              animate={{ 
                x: [0, 80, -100, 0],
                y: [0, 120, 50, 0],
                scale: [1, 1.2, 1.5, 1],
              }}
              transition={{ duration: 22, repeat: Infinity, ease: "easeInOut" }}
              className={`absolute bottom-[-15%] left-[10%] w-[50%] h-[50%] rounded-full ${blobColors[2]} blur-[120px] transition-colors duration-2000`} 
            />
            <motion.div 
              key={`${currentPage}-blob-4`}
              animate={{ 
                x: [0, -60, 40, 0],
                y: [0, -100, 80, 0],
                scale: [0.8, 1.2, 1, 0.8],
              }}
              transition={{ duration: 28, repeat: Infinity, ease: "easeInOut" }}
              className={`absolute top-[40%] left-[30%] w-[40%] h-[40%] rounded-full ${blobColors[3]} blur-[130px] transition-colors duration-2000`} 
            />
          </div>
          
          {/* Top Nav */}
          <nav className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 sticky top-0 z-40 shadow-sm">
            <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
              <motion.div 
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="flex items-center gap-2 font-extrabold text-xl tracking-tight text-slate-900 dark:text-white cursor-pointer" 
                onClick={() => setCurrentPage('home')}
              >
                <div className="bg-indigo-600 p-1.5 rounded-lg text-white">
                  <Zap className="w-5 h-5" />
                </div>
                Complify AI
              </motion.div>
              <div className="flex items-center gap-4">
                {!user && isAuthReady && (
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => setShowLoginModal(true)}
                    className="px-4 py-2 bg-indigo-600 text-white text-xs font-bold rounded-xl shadow-lg shadow-indigo-500/20"
                  >
                    Sign In
                  </motion.button>
                )}
                {user && (
                  <div className="flex items-center gap-3 bg-slate-100 dark:bg-slate-800 px-3 py-1.5 rounded-2xl border border-slate-200 dark:border-slate-700">
                    <img src={user.photoURL || `https://ui-avatars.com/api/?name=${user.displayName || user.phoneNumber || 'User'}`} className="w-6 h-6 rounded-full" alt="User" />
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 hidden sm:inline">{user.displayName || user.phoneNumber || 'User'}</span>
                  </div>
                )}
                <motion.button 
                  whileTap={{ scale: 0.95 }}
                  onClick={() => setIsDarkMode(!isDarkMode)} 
                  className={`relative flex items-center gap-1.5 p-1 rounded-2xl transition-all duration-500 border ${
                    isDarkMode 
                      ? 'bg-slate-800 border-slate-700 shadow-inner' 
                      : 'bg-white border-slate-200 shadow-sm'
                  }`}
                >
                  <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl transition-all duration-300 ${
                    !isDarkMode 
                      ? 'bg-amber-100 text-amber-600 shadow-sm' 
                      : 'text-slate-400 hover:text-slate-600'
                  }`}>
                    <Sun className="w-4 h-4" />
                    <span className="text-xs font-bold hidden sm:inline">Light</span>
                  </div>
                  <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl transition-all duration-300 ${
                    isDarkMode 
                      ? 'bg-indigo-600 text-white shadow-md' 
                      : 'text-slate-500 hover:text-slate-300'
                  }`}>
                    <Moon className="w-4 h-4" />
                    <span className="text-xs font-bold hidden sm:inline">Dark</span>
                  </div>
                </motion.button>
              </div>
            </div>
          </nav>

          {/* Main Content Area */}
          <AnimatePresence mode="wait">
            {currentPage === 'home' && <div key="home">{renderHome()}</div>}
            {currentPage === 'search' && <div key="search">{renderSearch()}</div>}
            {currentPage === 'cabs' && <div key="cabs">{renderCabs()}</div>}
            {currentPage === 'history' && <div key="history">{renderDashboard()}</div>}
            {currentPage === 'settings' && <div key="settings">{renderSettings()}</div>}
          </AnimatePresence>

          {/* Bottom Nav */}
          <nav className="fixed bottom-0 left-0 right-0 bg-white dark:bg-[#1e293b] border-t border-slate-200 dark:border-slate-800 z-40 pb-safe">
            <div className="flex items-center justify-around p-2 max-w-md mx-auto">
              <NavItem icon={HomeIcon} label="Home" id="home" />
              <NavItem icon={Search} label="Search" id="search" />
              <NavItem icon={Car} label="Cabs" id="cabs" />
              <NavItem icon={LayoutDashboard} label="History" id="history" />
              <NavItem icon={Settings} label="Settings" id="settings" />
            </div>
          </nav>

          {renderLocationModal()}
          {renderBookingConfirmation()}
          {renderTutorial()}
        </div>
      </div>
    </ErrorBoundary>
  );
}
