import { StrictMode } from 'react'
import { AuthGate } from './auth-gate'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import '@fontsource/inter/400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import './style.css'
import { Profile } from './workspace'
import { ActionLink, Intro, Loading } from './ui'
const documents=(kind:'invoice'|'estimate')=>async()=>{
  const {DocumentPage}=await import('./document')
  return {Component:()=> <DocumentPage kind={kind}/>}
}
const router=createBrowserRouter([{Component:AuthGate,HydrateFallback:()=> <Loading/>,children:[
  {index:true,lazy:async()=>({Component:(await import('./dashboard')).Dashboard})},
  {path:'invoices/new',lazy:documents('invoice')},
  {path:'estimates/new',lazy:documents('estimate')},
  {path:'invoices',lazy:async()=>({Component:(await import('./records')).Records})},
  {path:'terms',lazy:async()=>({Component:(await import('./settings')).Terms})},
  {path:'settings',lazy:async()=>({Component:(await import('./settings')).Settings})},
  {path:'profile',Component:Profile},
  {path:'*',element:<Intro title="Page not found"><ActionLink to="/">Back to dashboard</ActionLink></Intro>}
]}])
createRoot(document.getElementById('root')!).render(<StrictMode><RouterProvider router={router}/></StrictMode>)
