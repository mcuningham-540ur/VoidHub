pragma solidity ^08.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract VoidHub is ZamaEthereumConfig {
    
    struct SubscriptionData {
        string contentId;                    
        euint32 encryptedContent;        
        uint256 subscriptionPrice;          
        uint256 duration;          
        string contentDescription;            
        address creator;               
        uint256 timestamp;             
        uint32 decryptedContent; 
        bool isActive; 
    }
    

    mapping(string => SubscriptionData) public subscriptionData;
    
    string[] public contentIds;
    
    event SubscriptionCreated(string indexed contentId, address indexed creator);
    event ContentDecrypted(string indexed contentId, uint32 decryptedContent);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createSubscription(
        string calldata contentId,
        string calldata contentDescription,
        externalEuint32 encryptedContent,
        bytes calldata inputProof,
        uint256 subscriptionPrice,
        uint256 duration
    ) external {
        require(bytes(subscriptionData[contentId].contentId).length == 0, "Content already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedContent, inputProof)), "Invalid encrypted content");
        
        subscriptionData[contentId] = SubscriptionData({
            contentId: contentId,
            encryptedContent: FHE.fromExternal(encryptedContent, inputProof),
            subscriptionPrice: subscriptionPrice,
            duration: duration,
            contentDescription: contentDescription,
            creator: msg.sender,
            timestamp: block.timestamp,
            decryptedContent: 0,
            isActive: true
        });
        
        FHE.allowThis(subscriptionData[contentId].encryptedContent);
        
        FHE.makePubliclyDecryptable(subscriptionData[contentId].encryptedContent);
        
        contentIds.push(contentId);
        
        emit SubscriptionCreated(contentId, msg.sender);
    }
    
    function decryptContent(
        string calldata contentId, 
        bytes memory abiEncodedClearContent,
        bytes memory decryptionProof
    ) external {
        require(bytes(subscriptionData[contentId].contentId).length > 0, "Content does not exist");
        require(subscriptionData[contentId].isActive, "Subscription inactive");
        
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(subscriptionData[contentId].encryptedContent);
        
        FHE.checkSignatures(cts, abiEncodedClearContent, decryptionProof);
        
        uint32 decodedContent = abi.decode(abiEncodedClearContent, (uint32));
        
        subscriptionData[contentId].decryptedContent = decodedContent;
        
        emit ContentDecrypted(contentId, decodedContent);
    }
    
    function getEncryptedContent(string calldata contentId) external view returns (euint32) {
        require(bytes(subscriptionData[contentId].contentId).length > 0, "Content does not exist");
        return subscriptionData[contentId].encryptedContent;
    }
    
    function getSubscriptionData(string calldata contentId) external view returns (
        string memory contentDescription,
        uint256 subscriptionPrice,
        uint256 duration,
        address creator,
        uint256 timestamp,
        bool isActive,
        uint32 decryptedContent
    ) {
        require(bytes(subscriptionData[contentId].contentId).length > 0, "Content does not exist");
        SubscriptionData storage data = subscriptionData[contentId];
        
        return (
            data.contentDescription,
            data.subscriptionPrice,
            data.duration,
            data.creator,
            data.timestamp,
            data.isActive,
            data.decryptedContent
        );
    }
    
    function getAllContentIds() external view returns (string[] memory) {
        return contentIds;
    }
    
    function disableSubscription(string calldata contentId) external {
        require(msg.sender == subscriptionData[contentId].creator, "Only creator can disable");
        subscriptionData[contentId].isActive = false;
    }
    
    function isAvailable() public pure returns (bool) {
        return true;
    }
}