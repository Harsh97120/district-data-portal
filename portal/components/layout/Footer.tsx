export default function Footer() {
  return (
    <footer className="bg-[#0F1117] border-t border-[#2D3148] mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-white">
              India District Data Portal{" "}
              <span className="text-xs font-medium text-orange-400">· BMP PROJECT</span>
            </p>
            <p className="text-xs text-gray-400 mt-1">
              Developed by Naitik Patel and Harsh Patel, DA-IICT, Gandhinagar
            </p>
          </div>

          <p className="text-xs text-gray-500">&copy; 2026 India District Data Portal</p>
        </div>
      </div>
    </footer>
  );
}
