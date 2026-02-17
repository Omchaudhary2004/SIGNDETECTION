import { useState } from 'react'
import reactLogo from './assets/react.svg'
import viteLogo from '/vite.svg'
import './App.css'
import Camera from './component/detect';
// import SignLanguageDetector from './component/Signlanguagedetectorpreview';
import SignLanguageDetector from './component/Signlanguagedetector';
import { BrowserRouter, Routes, Route, Link, Outlet, Router } from 'react-router-dom';


function App() {
  // const [count, setCount] = useState(0)

  return (
    <div>
      {/* <Camera /> */}
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<SignLanguageDetector />} />
        </Routes>
      </BrowserRouter>
    </div>
  )
}

export default App
