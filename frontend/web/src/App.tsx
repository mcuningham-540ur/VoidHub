import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface SubscriptionData {
  id: string;
  name: string;
  encryptedValue: number;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [subscriptions, setSubscriptions] = useState<SubscriptionData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingSubscription, setCreatingSubscription] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending" as const, 
    message: "" 
  });
  const [newSubscriptionData, setNewSubscriptionData] = useState({ name: "", encryptedValue: "", description: "" });
  const [selectedSubscription, setSelectedSubscription] = useState<SubscriptionData | null>(null);
  const [decryptedData, setDecryptedData] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [stats, setStats] = useState({ total: 0, verified: 0, averageValue: 0, recent: 0 });

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting} = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) {
        return;
      }
      
      if (isInitialized) {
        return;
      }
      
      if (fhevmInitializing) {
        return;
      }
      
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('Failed to initialize FHEVM:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed." 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDataAndContract();
  }, [isConnected]);

  useEffect(() => {
    if (subscriptions.length > 0) {
      const total = subscriptions.length;
      const verified = subscriptions.filter(s => s.isVerified).length;
      const averageValue = subscriptions.reduce((sum, s) => sum + s.publicValue1, 0) / total;
      const oneWeekAgo = Date.now()/1000 - 604800;
      const recent = subscriptions.filter(s => s.timestamp > oneWeekAgo).length;
      
      setStats({ total, verified, averageValue, recent });
    }
  }, [subscriptions]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        setSubscriptions([]);
        return;
      }
      
      const businessIds = await contract.getAllBusinessIds();
      const subscriptionsList: SubscriptionData[] = [];
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          subscriptionsList.push({
            id: businessId,
            name: businessData.name,
            encryptedValue: 0,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading business data:', e);
        }
      }
      
      setSubscriptions(subscriptionsList);
    } catch (e) {
      console.error('Failed to load data from blockchain:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data from blockchain" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setSubscriptions([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Please connect your wallet" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Please wait for FHEVM initialization" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setShowCreateModal(true);
  };

  const createSubscription = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized." 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setCreatingSubscription(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating subscription with FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      const encryptedValue = parseInt(newSubscriptionData.encryptedValue) || 0;
      const businessId = `sub-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, encryptedValue);
      
      const tx = await contract.createBusinessData(
        businessId,
        newSubscriptionData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        0,
        0,
        newSubscriptionData.description
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for transaction confirmation..." });
      await tx.wait();
      
      setTransactionStatus({ visible: true, status: "success", message: "Subscription created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadData();
      setShowCreateModal(false);
      setNewSubscriptionData({ name: "", encryptedValue: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingSubscription(false); 
    }
  };

  const handleDecryptClick = async (subscriptionId: string) => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Please connect your wallet" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized." 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    return await decryptData(subscriptionId);
  };

  const decryptData = async (subscriptionId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(subscriptionId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(subscriptionId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(subscriptionId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      
      await loadData();
      
      setTransactionStatus({ visible: true, status: "success", message: "Data decrypted successfully!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      return Number(clearValue);
      
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data is already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        await loadData();
        return null;
      }
      
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed: " + (e.message || "Unknown error") 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const checkAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (contract) {
        const available = await contract.isAvailable();
        if (available) {
          setTransactionStatus({ visible: true, status: "success", message: "System is available" });
          setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        }
      }
    } catch (e) {
      console.error('Error checking availability:', e);
    }
  };

  const filteredSubscriptions = subscriptions.filter(sub => 
    sub.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    sub.description.toLowerCase().includes(searchTerm.toLowerCase())
  );

  if (loading) return (
    <div className="loading-screen">
      <div className="loading-spinner"></div>
      <p>Loading Ghost Subscription Hub...</p>
    </div>
  );

  return (
    <div className="app-container">
      <div className="sidebar">
        <div className="logo">
          <h1>VoidHub</h1>
          <p>Ghost Subscription Hub</p>
        </div>
        
        <nav className="nav-menu">
          <button className="nav-item active">Dashboard</button>
          <button className="nav-item">Subscriptions</button>
          <button className="nav-item">Analytics</button>
          <button className="nav-item">Settings</button>
        </nav>
        
        <div className="wallet-section">
          <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false} />
        </div>
      </div>
      
      <div className="main-content">
        <header className="app-header">
          <div className="search-bar">
            <input 
              type="text" 
              placeholder="Search subscriptions..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          
          <div className="header-actions">
            <button onClick={checkAvailability} className="action-btn">Check System</button>
            <button onClick={handleCreateClick} className="primary-btn">+ New Subscription</button>
          </div>
        </header>
        
        <div className="dashboard-panels">
          <div className="panel gradient-panel">
            <h3>Total Subscriptions</h3>
            <div className="stat-value">{stats.total}</div>
            <div className="stat-trend">+{stats.recent} this week</div>
          </div>
          
          <div className="panel gradient-panel">
            <h3>Verified Content</h3>
            <div className="stat-value">{stats.verified}</div>
            <div className="stat-trend">FHE Protected</div>
          </div>
          
          <div className="panel gradient-panel">
            <h3>Avg Value</h3>
            <div className="stat-value">{stats.averageValue.toFixed(1)}</div>
            <div className="stat-trend">Encrypted Data</div>
          </div>
        </div>
        
        <div className="content-section">
          <div className="section-header">
            <h2>Active Subscriptions</h2>
            <button onClick={loadData} className="refresh-btn" disabled={isRefreshing}>
              {isRefreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
          
          {!isConnected && (
            <div className="connect-notice">
              <p>Connect wallet to interact with encrypted content</p>
            </div>
          )}
          
          <div className="subscriptions-list">
            {filteredSubscriptions.length === 0 ? (
              <div className="no-subscriptions">
                <p>No subscriptions found</p>
                <button onClick={handleCreateClick} className="primary-btn">Create First Subscription</button>
              </div>
            ) : filteredSubscriptions.map((subscription, index) => (
              <div className="subscription-card" key={index}>
                <div className="card-header">
                  <h3>{subscription.name}</h3>
                  <span className={`status-badge ${subscription.isVerified ? 'verified' : 'encrypted'}`}>
                    {subscription.isVerified ? 'Verified' : 'Encrypted'}
                  </span>
                </div>
                
                <p className="card-description">{subscription.description}</p>
                
                <div className="card-footer">
                  <div className="meta-info">
                    <span>Creator: {subscription.creator.substring(0, 6)}...{subscription.creator.substring(38)}</span>
                    <span>Date: {new Date(subscription.timestamp * 1000).toLocaleDateString()}</span>
                  </div>
                  
                  <div className="card-actions">
                    <button 
                      onClick={() => setSelectedSubscription(subscription)}
                      className="view-btn"
                    >
                      View Details
                    </button>
                    
                    {subscription.isVerified ? (
                      <span className="decrypted-value">Value: {subscription.decryptedValue}</span>
                    ) : (
                      <button 
                        onClick={() => handleDecryptClick(subscription.id)}
                        className="decrypt-btn"
                        disabled={!isConnected || isDecrypting}
                      >
                        Decrypt
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h2>Create New Subscription</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="fhe-notice">
                <p>All data is encrypted with FHE for privacy protection</p>
              </div>
              
              <div className="form-group">
                <label>Subscription Name</label>
                <input 
                  type="text" 
                  value={newSubscriptionData.name}
                  onChange={(e) => setNewSubscriptionData({...newSubscriptionData, name: e.target.value})}
                  placeholder="Enter subscription name..."
                />
              </div>
              
              <div className="form-group">
                <label>Encrypted Value (Integer)</label>
                <input 
                  type="number" 
                  value={newSubscriptionData.encryptedValue}
                  onChange={(e) => setNewSubscriptionData({...newSubscriptionData, encryptedValue: e.target.value})}
                  placeholder="Enter encrypted value..."
                />
              </div>
              
              <div className="form-group">
                <label>Description</label>
                <textarea 
                  value={newSubscriptionData.description}
                  onChange={(e) => setNewSubscriptionData({...newSubscriptionData, description: e.target.value})}
                  placeholder="Enter description..."
                  rows={3}
                />
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="secondary-btn">Cancel</button>
              <button 
                onClick={createSubscription} 
                disabled={creatingSubscription || isEncrypting || !newSubscriptionData.name || !newSubscriptionData.encryptedValue}
                className="primary-btn"
              >
                {creatingSubscription || isEncrypting ? "Creating..." : "Create"}
              </button>
            </div>
          </div>
        </div>
      )}
      
      {selectedSubscription && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h2>Subscription Details</h2>
              <button onClick={() => {
                setSelectedSubscription(null);
                setDecryptedData(null);
              }} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="detail-item">
                <span>Name:</span>
                <strong>{selectedSubscription.name}</strong>
              </div>
              
              <div className="detail-item">
                <span>Description:</span>
                <p>{selectedSubscription.description}</p>
              </div>
              
              <div className="detail-item">
                <span>Creator:</span>
                <strong>{selectedSubscription.creator.substring(0, 6)}...{selectedSubscription.creator.substring(38)}</strong>
              </div>
              
              <div className="detail-item">
                <span>Status:</span>
                <strong className={selectedSubscription.isVerified ? 'verified' : 'encrypted'}>
                  {selectedSubscription.isVerified ? 'Verified' : 'Encrypted'}
                </strong>
              </div>
              
              <div className="data-section">
                <h3>Encrypted Data</h3>
                <div className="data-row">
                  <span>Value:</span>
                  <div className="data-value">
                    {selectedSubscription.isVerified ? 
                      `${selectedSubscription.decryptedValue} (Verified)` : 
                      decryptedData !== null ? 
                      `${decryptedData} (Decrypted)` : 
                      "🔒 Encrypted"
                    }
                  </div>
                  
                  {!selectedSubscription.isVerified && (
                    <button 
                      onClick={async () => {
                        const result = await handleDecryptClick(selectedSubscription.id);
                        if (result !== null) {
                          setDecryptedData(result);
                        }
                      }}
                      className="decrypt-btn"
                      disabled={!isConnected || isDecrypting}
                    >
                      {isDecrypting ? "Decrypting..." : "Decrypt"}
                    </button>
                  )}
                </div>
              </div>
              
              {selectedSubscription.isVerified && (
                <div className="chart-section">
                  <h3>Data Visualization</h3>
                  <div className="chart-container">
                    <div className="chart-bar" style={{ width: `${Math.min(100, selectedSubscription.decryptedValue)}%` }}>
                      <span>Value: {selectedSubscription.decryptedValue}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
            
            <div className="modal-footer">
              <button onClick={() => {
                setSelectedSubscription(null);
                setDecryptedData(null);
              }} className="secondary-btn">Close</button>
            </div>
          </div>
        </div>
      )}
      
      {transactionStatus.visible && (
        <div className="notification">
          <div className={`notification-content ${transactionStatus.status}`}>
            {transactionStatus.status === "pending" && <div className="spinner"></div>}
            {transactionStatus.status === "success" && <div className="icon">✓</div>}
            {transactionStatus.status === "error" && <div className="icon">✗</div>}
            <div className="message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;