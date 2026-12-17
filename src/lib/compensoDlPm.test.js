import { describe, it, expect } from "vitest";
import { calcolaCompensoDlPm, parametroP, COMPENSO_DEFAULT } from "./compensoDlPm";

describe("calcolo compenso DL + PM (D.M. 17/06/2016)", () => {
  it("P = 0,03 + 10/V^0,4", () => {
    expect(parametroP(1500000)).toBeCloseTo(0.03 + 10 / Math.pow(1500000, 0.4), 10);
    expect(parametroP(0)).toBe(0);
  });

  it("riproduce il foglio Excel (1.500.000 edili, 700.000 impianti, sconto 20%)", () => {
    const r = calcolaCompensoDlPm({ edili: 1500000, impianti: 700000, settimane: 24 });
    const dlE = 1500000 * (0.03 + 10 / Math.pow(1500000, 0.4)) * 0.95 * 0.32;
    const dlI = 700000 * (0.03 + 10 / Math.pow(700000, 0.4)) * 0.85 * 0.32;
    expect(r.dlLordo).toBeCloseTo(dlE + dlI, 1);
    expect(r.pmLordo).toBe(33000);
    expect(r.dl).toBeCloseTo((dlE + dlI) * 0.8, 1);
    expect(r.pm).toBe(26400);
    expect(r.settimanale).toBeCloseTo(r.totale / 24, 1);
  });

  it("G, Q, aliquota e sconto modificabili; campi vuoti = 0", () => {
    const r = calcolaCompensoDlPm({ edili: "100000", impianti: "", gEdilizia: "1,2", qDl: 0.4, aliquotaPm: 2, sconto: 0 });
    expect(r.dlImpianti).toBe(0);
    expect(r.dl).toBeCloseTo(100000 * parametroP(100000) * 1.2 * 0.4, 1);
    expect(r.pm).toBe(2000);
    expect(calcolaCompensoDlPm({}).totale).toBe(0);
    expect(COMPENSO_DEFAULT.gEdilizia).toBe(0.95);
  });
});
