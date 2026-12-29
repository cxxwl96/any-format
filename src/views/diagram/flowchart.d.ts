declare module 'flowchart.js' {
  export interface FlowChartSymbol {
    key: string
  }
  export interface FlowChartInstance {
    drawSVG(container: HTMLElement | string, options?: Record<string, unknown>): void
    clean(): void
  }
  const FlowChart: {
    parse(code: string): FlowChartInstance
  }
  export default FlowChart
}
