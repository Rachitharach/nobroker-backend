
const axios = require("axios");
const Property = require("../models/Property");

// Ask Llama to understand the property search request
const extractFilters = (message) => {
    return axios.post("http://127.0.0.1:11434/api/chat", {
        model: "llama3.2",
        stream: false,
        format: "json",
        messages: [
            {
                role: "system",
                content: `
You are a property search filter extractor.

Extract filters from the user's message.

Return ONLY valid JSON in this format:

{
    "isPropertySearch": true,
    "adType": "Rent",
    "city": "Bangalore",
    "location": "Whitefield",
    "bhkType": "2 BHK",
    "minPrice": null,
    "maxPrice": 25000,
    "type": "Residential"
}

Rules:
- adType must be Buy or Rent, otherwise null.
- city should be the city mentioned, otherwise null.
- location should be the locality mentioned, otherwise null.
- bhkType should use formats like 2 BHK, 3 BHK, 4 BHK.
- minPrice and maxPrice must be numbers or null.
- type should be Residential or Commercial, otherwise null.
- If no property search is requested, isPropertySearch must be false.
- Never invent filters that the user did not provide.
- If the user mentions only a budget, use maxPrice for "under",
  minPrice for "above", and both for "between".
                `,
            },
            {
                role: "user",
                content: message,
            },
        ],
    });
};

// Main chatbot controller
exports.chatWithBot = (req, res) => {
    const { message, history = [] } = req.body;

    if (!message || !message.trim()) {
        return res.status(400).json({
            success: false,
            message: "Please enter a message",
        });
    }

    extractFilters(message)
        .then((aiResponse) => {
            let filters;

            try {
                filters = JSON.parse(aiResponse.data.message.content);
                
            } catch (error) {
                throw new Error("Could not understand property search");
            }

            console.log("AI EXTRACTED FILTERS:", filters);

            if (!filters.isPropertySearch) {
                return axios.post(
                    "http://127.0.0.1:11434/api/chat",
                    {
                        model: "llama3.2",
                        stream: false,
                        messages: [
                            {
                                role: "system",
                                content: `
You are a helpful NoBroker assistant.
Answer general property-related questions clearly.
Never invent actual property listings or prices.
                                `,
                            },
                            ...history.filter(
                                (item) =>
                                    ["user", "assistant"].includes(item.role) &&
                                    typeof item.content === "string"
                            ).slice(-10),
                            {
                                role: "user",
                                content: message,
                            },
                        ],
                    },
                    { timeout: 120000 }
                ).then((response) => {
                    return res.status(200).json({
                        success: true,
                        reply: response.data.message.content,
                        properties: [],
                    });
                });
            }

            // Search only publicly visible properties
            const filter = {
                status: "Approved",
                isActive: { $ne: false },
            };

            if (filters.adType) {
                filter.adType = filters.adType;
            }

            if (filters.city) {
                filter.city = {
                    $regex: filters.city,
                    $options: "i",
                };
            }

            if (filters.location) {
                filter.$and = [
                    {
                        $or: [
                            { location: { $regex: filters.location, $options: "i" } },
                            { locality: { $regex: filters.location, $options: "i" } },
                            { address: { $regex: filters.location, $options: "i" } },
                        ],
                    },
                ];
            }

            if (filters.bhkType) {
                filter.bhkType = filters.bhkType;
            }

            if (filters.type) {
                filter.type = {
                    $regex: filters.type,
                    $options: "i",
                };
            }

            if (filters.minPrice !== null || filters.maxPrice !== null) {
                filter.price = {};

                if (filters.minPrice !== null) {
                    filter.price.$gte = filters.minPrice;
                }

                if (filters.maxPrice !== null) {
                    filter.price.$lte = filters.maxPrice;
                }
            }

            console.log("MONGODB CHATBOT FILTER:", filter);


                return Property.find(filter)
                    .select(
                        "_id title type adType apartmentType bhkType commercialType city location locality propertyType price"
                    )
                    .sort({ createdAt: -1 })
                    .limit(10)
                    .lean()
                    .then((properties) => {
                    return res.status(200).json({
                        success: true,
                        reply: properties.length
                            ? `I found ${properties.length} matching properties in our NoBroker database.`
                            : "Sorry, I couldn't find any properties matching those filters in our current listings. You can try changing your budget or location.",
                        properties,
                    });
                });
        })
        .catch((error) => {
            console.log("CHATBOT ERROR:", error.message);

            if (!res.headersSent) {
                res.status(500).json({
                    success: false,
                    message: "Chatbot failed to process your request",
                });
            }
        });
};
