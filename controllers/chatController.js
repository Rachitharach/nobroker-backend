
const axios = require("axios");
const Property = require("../models/Property");

// Ollama configuration
const OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama3.2";

// // AI provider configuration
// const AI_PROVIDER = process.env.AI_PROVIDER || "groq";



// Groq
// const GROQ_API_KEY = process.env.GROQ_API_KEY;
// const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-20b";

const CITIES = [
    "Bangalore",
    "Mumbai",
    "Delhi",
    "Pune",
    "Chennai",
    "Gurgaon",
    "Hyderabad",
    "Noida",
];

const UNAVAILABLE_MESSAGE =
    "I'm sorry, our AI assistant is currently unavailable. Please try again later. You can still explore properties using the website's search options.";

// Escape user/AI text before using it in MongoDB regex queries
const escapeRegex = (value) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Call Ollama
const callOllama = (messages, format) => {
    return axios.post(
        `${OLLAMA_URL}/api/chat`,
        {
            model: OLLAMA_MODEL,
            messages,
            stream: false,
            ...(format ? { format } : {}),
        },
        {
            timeout: 120000,
        }
    ).then((response) => {
        const content = response.data?.message?.content;

        if (typeof content !== "string" || !content.trim()) {
            throw new Error("Ollama returned an empty response.");
        }

        return content.trim();
    });
};



// Validate Ollama's extracted filters
const validateFilters = (data = {}) => {
    const filters = {
        isPropertySearch: data.isPropertySearch === true,
        adType: null,
        city: null,
        location: null,
        bhkType: null,
        minPrice: null,
        maxPrice: null,
        type: null,
    };

    if (!filters.isPropertySearch) {
        return filters;
    }

    if (["Buy", "Rent"].includes(data.adType)) {
        filters.adType = data.adType;
    }

    if (typeof data.city === "string") {
        const matchedCity = CITIES.find(
            (city) => city.toLowerCase() === data.city.trim().toLowerCase()
        );

        filters.city = matchedCity || null;
    }

    if (
        typeof data.location === "string" &&
        data.location.trim().length > 0 &&
        data.location.trim().length <= 100
    ) {
        filters.location = data.location.trim();
    }

    if (typeof data.bhkType === "string") {
        const match = data.bhkType.match(/^([1-9])\s*BHK$/i);

        if (match) {
            filters.bhkType = `${match[1]} BHK`;
        }
    }

    const validPrice = (price) =>
        typeof price === "number" &&
        Number.isFinite(price) &&
        price >= 0 &&
        price <= 1000000000;

    if (validPrice(data.minPrice)) {
        filters.minPrice = data.minPrice;
    }

    if (validPrice(data.maxPrice)) {
        filters.maxPrice = data.maxPrice;
    }

    if (["Residential", "Commercial"].includes(data.type)) {
        filters.type = data.type;
    }

    if (
        filters.minPrice !== null &&
        filters.maxPrice !== null &&
        filters.minPrice > filters.maxPrice
    ) {
        filters.minPrice = null;
        filters.maxPrice = null;
    }

    return filters;
};

// Ask Ollama to understand the user's message
const extractFilters = (message, history = []) => {
    const systemPrompt = `
You are the property-search understanding assistant for NoBroker.

Understand the user's message and return ONLY valid JSON.

Use this exact structure:
{
    "isPropertySearch": false,
    "adType": null,
    "city": null,
    "location": null,
    "bhkType": null,
    "minPrice": null,
    "maxPrice": null,
    "type": null
}

Rules:

1. isPropertySearch:
   true when the user wants to find, search, rent or buy a property.
   false for greetings and general conversations.

2. adType:
   "Rent" for rental properties.
   "Buy" for properties for sale.
   null if not specified.

3. city:
   Extract only one supported city:
   ${CITIES.join(", ")}.
   Use the correct spelling. Do not put a locality here.

4. location:
   Extract the locality or area separately from the city.
   Examples: Whitefield, Marathahalli, Koramangala.
   null if not specified.

5. bhkType:
   Use formats such as "1 BHK", "2 BHK", "3 BHK".
   null if not specified.

6. minPrice and maxPrice:
   Return numbers only.
   "under 25000" means maxPrice = 25000.
   "above 20000" means minPrice = 20000.
   "between 20000 and 30000" means both values.
   "25k" means 25000.
   "25 lakh" means 2500000.
   Do not invent a budget.

7. type:
   "Residential" for houses, flats and apartments.
   "Commercial" for shops and offices.
   null if not clear.

8. Do not invent filters.
9. Use conversation history to understand follow-up messages.
10. If the user changes only the budget or locality, preserve other relevant search details from history when appropriate.
11. If the message is a general question, isPropertySearch must be false.

Return JSON only. Do not include Markdown.
`;

    const safeHistory = Array.isArray(history)
        ? history
            .filter((item) =>
                item &&
                ["user", "assistant"].includes(item.role) &&
                typeof item.content === "string"
            )
            .slice(-10)
            .map((item) => ({
                role: item.role,
                content: item.content.slice(0, 2000),
            }))
        : [];

    const messages = [
        { role: "system", content: systemPrompt },
        ...safeHistory,
        { role: "user", content: message },
    ];

    return callOllama(messages, "json").then((content) => {
        const parsed = JSON.parse(content);
        return validateFilters(parsed);
    });
};

// Ask Ollama to generate a reply using verified MongoDB results
const generateReply = (message, history, filters, properties) => {
    const propertyInformation = properties.map((property) => ({
        id: property._id,
        title: property.title,
        type: property.type,
        adType: property.adType,
        bhkType: property.bhkType,
        city: property.city,
        location: property.location,
        locality: property.locality,
        price: property.price,
    }));

    const systemPrompt = `
You are the friendly NoBroker AI assistant.

Respond naturally, helpfully and concisely.

You can answer general questions and help users understand property searching.

When property search results are provided:
- Use ONLY the supplied MongoDB property information.
- Mention the number of matching properties.
- Never invent property details, locations or prices.
- The frontend displays the actual property cards separately.
- If no properties match, politely explain that and suggest changing the filters.
- Never claim that properties exist if the result list is empty.

Never invent information about NoBroker services.
If you do not know something, say so.

Return only the response text.
`;

    const context = {
        userMessage: message,
        searchFilters: filters,
        matchingPropertyCount: properties.length,
        matchingProperties: propertyInformation,
    };

    const safeHistory = Array.isArray(history)
        ? history
            .filter((item) =>
                item &&
                ["user", "assistant"].includes(item.role) &&
                typeof item.content === "string"
            )
            .slice(-10)
            .map((item) => ({
                role: item.role,
                content: item.content.slice(0, 2000),
            }))
        : [];

    return callOllama([
        { role: "system", content: systemPrompt },
        ...safeHistory,
        {
            role: "user",
            content:
                "Respond to the user using this verified context:\n" +
                JSON.stringify(context),
        },
    ]);
};

// Main chatbot controller
exports.chatWithBot = (req, res) => {
    const { message, history = [] } = req.body;

    if (
        typeof message !== "string" ||
        !message.trim()
    ) {
        return res.status(400).json({
            success: false,
            message: "Please enter a message.",
        });
    }

    if (!Array.isArray(history)) {
        return res.status(400).json({
            success: false,
            message: "Invalid conversation history.",
        });
    }

    const userMessage = message.trim();

    // First Ollama call: understand the message
    extractFilters(userMessage, history)

        .then((filters) => {
            console.log("OLLAMA EXTRACTED FILTERS:", filters);

            // General conversation: Ollama replies without searching MongoDB
            if (!filters.isPropertySearch) {
                return generateReply(
                    userMessage,
                    history,
                    filters,
                    []
                ).then((reply) => ({
                    reply,
                    properties: [],
                }));
            }

            // Build MongoDB query using extracted filters
            const filter = {
                status: "Approved",
                isActive: { $ne: false },
            };

            if (filters.adType) {
                filter.adType = filters.adType;
            }

            if (filters.city) {
                filter.city = {
                    $regex: escapeRegex(filters.city),
                    $options: "i",
                };
            }

            if (filters.location) {
                const locationRegex = escapeRegex(filters.location);

                filter.$or = [
                    { location: { $regex: locationRegex, $options: "i" } },
                    { locality: { $regex: locationRegex, $options: "i" } },
                    { address: { $regex: locationRegex, $options: "i" } },
                ];
            }

            if (filters.bhkType) {
                filter.bhkType = filters.bhkType;
            }

            if (filters.type) {
                filter.type = {
                    $regex: escapeRegex(filters.type),
                    $options: "i",
                };
            }

            if (
                filters.minPrice !== null ||
                filters.maxPrice !== null
            ) {
                filter.price = {};

                if (filters.minPrice !== null) {
                    filter.price.$gte = filters.minPrice;
                }

                if (filters.maxPrice !== null) {
                    filter.price.$lte = filters.maxPrice;
                }
            }

            console.log("MONGODB CHATBOT FILTER:", filter);

            // Search MongoDB Atlas for actual approved properties
            return Property.find(filter)
                .select(
                    "_id title type adType apartmentType bhkType commercialType city location locality propertyType price"
                )
                .sort({ createdAt: -1 })
                .limit(10)
                .lean()

                .then((properties) => {
                    // Second Ollama call: generate a reply from actual results
                    return generateReply(
                        userMessage,
                        history,
                        filters,
                        properties
                    ).then((reply) => ({
                        reply,
                        properties,
                    }));
                });
        })

        .then((result) => {
            return res.status(200).json({
                success: true,
                reply: result.reply,
                properties: result.properties,
            });
        })

        .catch((error) => {
            console.error(
                "CHATBOT ERROR:",
                error.response?.data || error.message
            );

            // Ollama unavailable or timed out
            if (
                error.code === "ECONNREFUSED" ||
                error.code === "ECONNABORTED" ||
                error.code === "ETIMEDOUT" ||
                error.response?.status >= 500
            ) {
                return res.status(503).json({
                    success: false,
                    reply: UNAVAILABLE_MESSAGE,
                    message: UNAVAILABLE_MESSAGE,
                    properties: [],
                });
            }

            // Ollama returned invalid JSON or another AI processing error
            if (
                error instanceof SyntaxError ||
                error.message?.includes("Ollama")
            ) {
                return res.status(503).json({
                    success: false,
                    reply: UNAVAILABLE_MESSAGE,
                    message: UNAVAILABLE_MESSAGE,
                    properties: [],
                });
            }

            return res.status(500).json({
                success: false,
                reply: "Sorry, something went wrong while processing your request. Please try again.",
                message: "Unable to process your request right now.",
                properties: [],
            });
        });
};
