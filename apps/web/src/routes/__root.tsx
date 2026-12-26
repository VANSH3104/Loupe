import { useEffect, useState, type ComponentType } from 'react'
import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'
import { TooltipProvider } from '../components/ui/tooltip'
import { Toaster } from '../components/ui/sonner'

import appCss from '../styles.css?url'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'Loupe — One space. Infinite ways to create.',
      },
      {
        name: 'description',
        content: 'Loupe is an AI-powered, all-in-one creative platform for video editing, visual design, motion graphics, animation, and creative composition.',
      },
    ],
    links: [
      {
        rel: 'icon',
        href: '/favicon.svg?v=2',
        type: 'image/svg+xml',
      },
      {
        rel: 'alternate icon',
        href: '/favicon.ico?v=2',
        type: 'image/x-icon',
      },
      {
        rel: 'preconnect',
        href: 'https://fonts.googleapis.com',
      },
      {
        rel: 'preconnect',
        href: 'https://fonts.gstatic.com',
        crossOrigin: 'anonymous',
      },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Anton&family=Archivo+Black&family=Bangers&family=Bebas+Neue&family=DM+Serif+Display:ital@0;1&family=Inter:wght@400;500;600;700;800;900&family=JetBrains+Mono:wght@400;500;600;700;800&family=Montserrat:ital,wght@0,400;0,500;0,600;0,700;0,800;0,900;1,400;1,700&family=Pacifico&family=Permanent+Marker&family=Playfair+Display:wght@400..900&family=Poppins:ital,wght@0,400;0,500;0,600;0,700;0,800;0,900;1,400;1,700&family=Space+Grotesk:wght@400;500;600;700&display=swap',
      },
      {
        rel: 'stylesheet',
        href: appCss,
      },
    ],
  }),
  shellComponent: RootDocument,
})

function DevAgentation() {
  const [AgentationComponent, setAgentationComponent] =
    useState<ComponentType<{ endpoint?: string }> | null>(null)

  useEffect(() => {
    if (!import.meta.env.DEV) return
    let active = true
    import('agentation')
      .then((mod) => {
        if (active && mod.Agentation) {
          setAgentationComponent(() => mod.Agentation)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  if (!import.meta.env.DEV || !AgentationComponent) return null
  return <AgentationComponent endpoint="http://localhost:4747" />
}

function RootDocument({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const applyAppearance = () => {
      try {
        const raw = localStorage.getItem('loupe_appearance_v1')
        if (!raw) return
        const prefs = JSON.parse(raw) as { theme?: string; accent?: string; playhead?: string }
        document.documentElement.classList.toggle('light', prefs.theme === 'light')
        if (prefs.accent) {
          document.documentElement.style.setProperty('--loupe-accent', prefs.accent)
        }
        if (prefs.playhead) {
          document.documentElement.style.setProperty('--loupe-playhead', prefs.playhead)
        }
      } catch {
        // ignore invalid appearance cache
      }
    }
    applyAppearance()
    window.addEventListener('loupe-appearance-updated', applyAppearance)
    window.addEventListener('storage', applyAppearance)
    return () => {
      window.removeEventListener('loupe-appearance-updated', applyAppearance)
      window.removeEventListener('storage', applyAppearance)
    }
  }, [])

  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <TooltipProvider>
          {children}
          <Toaster position="top-right" />
        </TooltipProvider>
        <DevAgentation />
        <TanStackDevtools
          config={{
            position: 'bottom-right',
          }}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}
