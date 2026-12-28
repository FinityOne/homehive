import '@/styles/brand-tokens.css'
import Nav from '@/components/Nav'
import Footer from '@/components/Footer'
import UtmCapture from '@/components/UtmCapture'
import VisitTracker from '@/components/VisitTracker'
import GoogleOneTap from '@/components/GoogleOneTap'
import EmailGate from '@/components/EmailGate'
import LocationPrompt from '@/components/LocationPrompt'

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <UtmCapture />
      <VisitTracker />
      <GoogleOneTap />
      <Nav />
      {children}
      <Footer />
      {/* Both of these occupy the bottom-left slot and coordinate over it
          through `ASK_SLOT_KEY`, so a visitor is never asked two things at
          once. LocationPrompt appears first (9s) and EmailGate later (22s). */}
      <LocationPrompt />
      <EmailGate />
    </>
  )
}
