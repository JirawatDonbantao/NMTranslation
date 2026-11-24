import { Component } from 'react'

// หน้าเว็บพังกลางทาง → บอกและมีทางไปต่อ แทนหน้าขาว · เปลี่ยนหน้า (hash) = ลองแสดงใหม่
class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('หน้าเว็บพัง:', error, info?.componentStack)
  }

  componentDidMount() {
    this.reset = () => this.state.error && this.setState({ error: null })
    window.addEventListener('hashchange', this.reset)
  }

  componentWillUnmount() {
    window.removeEventListener('hashchange', this.reset)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className="mx-auto max-w-md px-4 py-20 text-center">
        <h1 className="font-reading text-2xl font-semibold">หน้านี้มีปัญหา</h1>
        <p className="mt-2 text-text-muted">สิ่งที่บันทึกแล้วไม่หาย ลองโหลดใหม่ หรือกลับห้องสมุด</p>
        <p className="mt-3 rounded-md bg-surface-2 p-3 text-left text-sm break-words text-text-muted">{String(this.state.error?.message ?? this.state.error)}</p>
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" onClick={() => window.location.reload()} className="min-h-11 cursor-pointer rounded-md bg-brand px-4 font-medium text-bg hover:opacity-90">
            โหลดใหม่
          </button>
          <a href="#/" className="inline-flex min-h-11 items-center rounded-md border border-control px-4 hover:bg-surface-2">
            กลับห้องสมุด
          </a>
        </div>
      </main>
    )
  }
}

export default ErrorBoundary
