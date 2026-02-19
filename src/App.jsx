import React from "react";
import {
  decode8021,
  encode8021,
  formatSchemaLabel,
  getSuffixMarker,
  normalizeHash,
  normalizeRpcUrl,
} from "./lib/erc8021.js";

const DEFAULT_RPC = "https://mainnet.base.org";

const TX_TYPES = [
  { id: "transaction", label: "Transaction" },
  { id: "userOp", label: "UserOperation (AA)" },
];

const MODES = [
  { id: "encode", label: "Encode" },
  { id: "decode", label: "Decode" },
];

const SCHEMAS = [
  { id: 0, label: "Schema 0 (Canonical)" },
  { id: 1, label: "Schema 1 (Custom)" },
  { id: 2, label: "Schema 2 (CBOR Data)" },
];

const JSON_RPC_HEADERS = {
  "Content-Type": "application/json",
};

async function callRpc(url, method, params) {
  const response = await fetch(url, {
    method: "POST",
    headers: JSON_RPC_HEADERS,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

  if (!response.ok) {
    throw new Error(`RPC request failed (${response.status}).`);
  }

  const payload = await response.json();
  if (payload.error) {
    throw new Error(payload.error.message || "RPC returned an error.");
  }

  return payload.result;
}

function ResultRow({ label, value }) {
  const displayValue =
    value === null || value === undefined || value === "" ? "—" : value;
  return (
    <div className="result-row">
      <div className="result-label">{label}</div>
      <div className="result-value">{displayValue}</div>
    </div>
  );
}

export default function App() {
  const [rpcUrl, setRpcUrl] = React.useState(DEFAULT_RPC);
  const [txType, setTxType] = React.useState("transaction");
  const [txHash, setTxHash] = React.useState("");
  const [checkState, setCheckState] = React.useState({
    status: "idle",
    message: "",
    data: null,
  });

  const [mode, setMode] = React.useState("encode");
  const [schemaId, setSchemaId] = React.useState(0);
  const [builderCodes, setBuilderCodes] = React.useState("");
  const [registryChainId, setRegistryChainId] = React.useState("");
  const [registryAddress, setRegistryAddress] = React.useState("");
  const [cborData, setCborData] = React.useState("");
  const [suffixInput, setSuffixInput] = React.useState("");
  const [suffixOutput, setSuffixOutput] = React.useState("");
  const [suffixResult, setSuffixResult] = React.useState(null);
  const [suffixError, setSuffixError] = React.useState("");

  const suffixMarker = getSuffixMarker();

  const handleCheck = async () => {
    const rpc = normalizeRpcUrl(rpcUrl);
    const hash = normalizeHash(txHash);

    if (!rpc) {
      setCheckState({ status: "error", message: "Enter an RPC URL.", data: null });
      return;
    }
    if (!hash) {
      setCheckState({
        status: "error",
        message: "Enter a transaction hash.",
        data: null,
      });
      return;
    }

    setCheckState({ status: "loading", message: "Checking attribution...", data: null });

    try {
      let calldata = "";
      if (txType === "transaction") {
        const result = await callRpc(rpc, "eth_getTransactionByHash", [hash]);
        if (!result) {
          throw new Error("Transaction not found.");
        }
        calldata = result.input || result.data || "";
      } else {
        let result;
        try {
          result = await callRpc(rpc, "eth_getUserOperationByHash", [hash]);
        } catch (error) {
          result = null;
        }

        if (!result) {
          throw new Error(
            "UserOperation not found. Ensure the RPC endpoint supports eth_getUserOperationByHash."
          );
        }

        const userOp = result.userOperation || result.userOp || result;
        calldata = userOp.callData || userOp.calldata || "";
      }

      if (!calldata || calldata === "0x") {
        throw new Error("No calldata found on this transaction.");
      }

      const decoded = decode8021(calldata);
      const attributed = decoded.attributed;
      const message = attributed
        ? decoded.error
          ? `8021 attribution detected, but ${decoded.error}`
          : "8021 attribution detected in calldata."
        : decoded.error || "No 8021 attribution found.";

      setCheckState({
        status: "success",
        message,
        data: {
          ...decoded,
          calldataLength: calldata.length / 2 - 1,
          calldataSuffix: `0x${calldata.slice(-suffixMarker.length)}`,
        },
      });
    } catch (error) {
      setCheckState({ status: "error", message: error.message, data: null });
    }
  };

  const handleEncodeDecode = () => {
    setSuffixError("");
    setSuffixOutput("");
    setSuffixResult(null);

    if (mode === "encode") {
      try {
        const output = encode8021({
          schemaId,
          codes: builderCodes,
          codeRegistryChainId: registryChainId,
          codeRegistryAddress: registryAddress,
          cborData,
        });
        setSuffixOutput(output);
      } catch (error) {
        setSuffixError(error.message);
      }
      return;
    }

    const decoded = decode8021(suffixInput);
    if (!decoded.attributed) {
      setSuffixError(decoded.error || "No 8021 suffix found.");
      return;
    }
    setSuffixResult(decoded);
  };

  return (
    <div className="page">
      <div className="container">
        <header className="hero">
          <div className="eyebrow">ERC-8021 Builder Codes</div>
          <h1>8021 Attribution Checker</h1>
          <p className="subtitle">Verify if a transaction is 8021 attributed.</p>
        </header>

        <section className="card">
          <div className="card-title">Transaction Checker</div>

          <div className="field">
            <label htmlFor="rpcUrl">RPC/Bundler URL</label>
            <input
              id="rpcUrl"
              type="text"
              value={rpcUrl}
              onChange={(event) => setRpcUrl(event.target.value)}
              placeholder="https://mainnet.base.org"
            />
            <div className="hint">RPC endpoint must allow browser CORS.</div>
          </div>

          <div className="field">
            <label>Transaction Type</label>
            <div className="segmented">
              {TX_TYPES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={txType === item.id ? "active" : ""}
                  onClick={() => setTxType(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label htmlFor="txHash">
              {txType === "transaction" ? "Transaction Hash" : "UserOperation Hash"}
            </label>
            <input
              id="txHash"
              type="text"
              value={txHash}
              onChange={(event) => setTxHash(event.target.value)}
              placeholder="0x..."
            />
          </div>

          <button className="primary" type="button" onClick={handleCheck}>
            Check Attribution
          </button>

          {checkState.status === "loading" && (
            <div className="notice">{checkState.message}</div>
          )}
          {checkState.status === "error" && (
            <div className="notice error">{checkState.message}</div>
          )}
          {checkState.status === "success" && (
            <div
              className={`result ${checkState.data?.attributed ? "success" : "warning"}`}
            >
              <div className="result-title">
                {checkState.data?.attributed
                  ? "8021 Attribution Detected"
                  : "No 8021 Attribution Found"}
              </div>
              <div className="result-body">
                <ResultRow
                  label="Message"
                  value={checkState.message || "No attribution suffix detected."}
                />
                <ResultRow label="Schema" value={formatSchemaLabel(checkState.data?.schemaId)} />
                <ResultRow label="Codes" value={checkState.data?.codes} />
                <ResultRow
                  label="Registry Chain"
                  value={checkState.data?.codeRegistryChainId}
                />
                <ResultRow
                  label="Registry Address"
                  value={checkState.data?.codeRegistryAddress}
                />
                <ResultRow label="Calldata Bytes" value={checkState.data?.calldataLength} />
              </div>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-title">Encode / Decode Attribution</div>
          <p className="card-subtitle">
            Create or decode ERC-8021 attribution suffixes for your transactions.
          </p>

          <div className="field">
            <label>Mode</label>
            <div className="segmented">
              {MODES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={mode === item.id ? "active" : ""}
                  onClick={() => setMode(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label>Schema</label>
            <div className="segmented">
              {SCHEMAS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={schemaId === item.id ? "active" : ""}
                  onClick={() => setSchemaId(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {mode === "encode" && (schemaId === 0 || schemaId === 1) && (
            <div className="field">
              <label htmlFor="builderCodes">Builder Codes (comma-separated)</label>
              <input
                id="builderCodes"
                type="text"
                value={builderCodes}
                onChange={(event) => setBuilderCodes(event.target.value)}
                placeholder="baseapp,morpho"
              />
              <div className="hint">Enter one or more builder codes separated by commas.</div>
            </div>
          )}

          {mode === "encode" && schemaId === 1 && (
            <div className="grid">
              <div className="field">
                <label htmlFor="registryChain">Registry Chain ID</label>
                <input
                  id="registryChain"
                  type="number"
                  value={registryChainId}
                  onChange={(event) => setRegistryChainId(event.target.value)}
                  placeholder="8453"
                />
              </div>
              <div className="field">
                <label htmlFor="registryAddress">Registry Address</label>
                <input
                  id="registryAddress"
                  type="text"
                  value={registryAddress}
                  onChange={(event) => setRegistryAddress(event.target.value)}
                  placeholder="0x..."
                />
              </div>
            </div>
          )}

          {mode === "encode" && schemaId === 2 && (
            <div className="field">
              <label htmlFor="cborData">CBOR Data (hex)</label>
              <textarea
                id="cborData"
                rows={3}
                value={cborData}
                onChange={(event) => setCborData(event.target.value)}
                placeholder="0x..."
              />
            </div>
          )}

          {mode === "decode" && (
            <div className="field">
              <label htmlFor="suffixInput">Attribution Suffix (hex)</label>
              <textarea
                id="suffixInput"
                rows={3}
                value={suffixInput}
                onChange={(event) => setSuffixInput(event.target.value)}
                placeholder="0x..."
              />
            </div>
          )}

          <button className="primary" type="button" onClick={handleEncodeDecode}>
            {mode === "encode" ? "Encode Attribution" : "Decode Attribution"}
          </button>

          {suffixError && <div className="notice error">{suffixError}</div>}

          {mode === "encode" && suffixOutput && (
            <div className="output">
              <div className="output-label">Attribution Suffix</div>
              <div className="output-value">{suffixOutput}</div>
            </div>
          )}

          {mode === "decode" && suffixResult && (
            <div className="result success">
              <div className="result-title">Decoded Attribution</div>
              <div className="result-body">
                <ResultRow label="Schema" value={formatSchemaLabel(suffixResult.schemaId)} />
                <ResultRow label="Codes" value={suffixResult.codes} />
                <ResultRow
                  label="Registry Chain"
                  value={suffixResult.codeRegistryChainId}
                />
                <ResultRow
                  label="Registry Address"
                  value={suffixResult.codeRegistryAddress}
                />
                <ResultRow label="CBOR Data" value={suffixResult.cborData} />
                {suffixResult.error && (
                  <ResultRow label="Warning" value={suffixResult.error} />
                )}
              </div>
            </div>
          )}
        </section>

        <section className="card light">
          <div className="card-title">What is 8021 Attribution?</div>
          <p>
            A transaction is considered "8021 attributed" when the last 16 bytes (32 hex
            characters) of its input data match the pattern <code>{suffixMarker}</code>.
          </p>
          <div className="code-block">{suffixMarker}</div>
          <p>
            This checker validates blockchain transactions against this pattern and decodes the
            attribution schema when present.
          </p>
          <a
            className="link"
            href="https://www.erc8021.com/"
            target="_blank"
            rel="noreferrer"
          >
            Learn more about ERC-8021.
          </a>
        </section>
      </div>
    </div>
  );
}
