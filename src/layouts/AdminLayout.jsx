import { Outlet } from 'react-router-dom'

export default function AdminLayout() {
  return (
    <div className="min-h-screen bg-[#090909] text-[#FFFFFF] flex flex-col font-sans selection:bg-[#f5c518] selection:text-[#090909] overflow-x-hidden w-full">
      <Outlet />
    </div>
  )
}
